using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Data;
using Chi.TradeLog.Repositories.OAuth;
using Dapper;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Npgsql;
using Xunit;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// MCP OAuth Repository 的真實 SQL（**需要真實 PostgreSQL**，Migration 0034 已套用）：
/// 一次性兌換、建立連線、輪替與重用、客戶端相符、撤銷連帶失效、多租戶外鍵。
/// 單元測試用的是記憶體假實作，SQL 本身（UPDATE … RETURNING、交易、複合外鍵）只有這裡驗得到。
/// 測試自建並清掉自己的使用者（email 前綴 <c>oauth-itest-</c>），刪使用者時資料一併串接刪除。
/// </summary>
public class OAuthRepositoryDatabaseTests
{
    private const string ClientId = "https://claude.ai/oauth/itest-client";
    private const string Resource = "https://keel.example/mcp";

    /// <summary>
    /// 完整生命週期：授權碼只能兌換一次 → 建立連線與通行證 → 驗證 → 輪替 → 舊的不能再用且可查出被重用 →
    /// 客戶端不符不能換 → 列出 → 別人撤銷不了 → 撤銷後通行證失效。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task FullLifecycle_AgainstRealDatabase()
    {
        var factory = CreateFactory();
        var repository = new OAuthRepository(factory);
        var userId = await SeedUserAsync(factory);
        var otherUserId = await SeedUserAsync(factory);
        var now = DateTimeOffset.UtcNow;

        try
        {
            var codeHash = Hash("code");
            await repository.InsertAuthorizationCodeAsync(new OAuthAuthorizationCodeDataModel
            {
                CodeHash = codeHash,
                UserId = userId,
                ClientId = ClientId,
                ClientName = "Claude",
                RedirectUri = "https://claude.ai/api/mcp/auth_callback",
                CodeChallenge = new string('a', 43),
                Scope = "keel:read keel:write",
                Resource = Resource,
                ExpiresAt = now.AddSeconds(60),
            });

            var redeemed = await repository.RedeemAuthorizationCodeAsync(codeHash, now);
            redeemed.Should().NotBeNull();
            redeemed!.UserId.Should().Be(userId);
            redeemed.RedirectUri.Should().Be("https://claude.ai/api/mcp/auth_callback");
            (await repository.RedeemAuthorizationCodeAsync(codeHash, now)).Should().BeNull("授權碼只能兌換一次");

            var first = Tokens("1", now);
            var grantId = await repository.CreateGrantWithTokensAsync(redeemed, first);
            (await repository.FindAuthorizationCodeAsync(codeHash))!.GrantId.Should().Be(grantId);

            var identity = await repository.FindActiveAccessTokenAsync(first.AccessTokenHash, now);
            identity.Should().NotBeNull();
            identity!.UserId.Should().Be(userId);
            identity.Scope.Should().Be("keel:read keel:write");
            identity.Resource.Should().Be(Resource);
            (await repository.FindActiveAccessTokenAsync(first.RefreshTokenHash, now)).Should().BeNull("換發通行證不能當存取通行證");
            (await repository.FindActiveAccessTokenAsync(first.AccessTokenHash, now.AddHours(2))).Should().BeNull("過期");

            (await repository.RotateRefreshTokenAsync(first.RefreshTokenHash, "https://claude.ai/oauth/other", Tokens("x", now))).Should()
                .BeNull("客戶端不符");

            var second = Tokens("2", now.AddMinutes(1));
            var rotated = await repository.RotateRefreshTokenAsync(first.RefreshTokenHash, ClientId, second);
            rotated.Should().NotBeNull();
            rotated!.GrantId.Should().Be(grantId);
            (await repository.FindActiveAccessTokenAsync(second.AccessTokenHash, now.AddMinutes(1))).Should().NotBeNull();

            (await repository.RotateRefreshTokenAsync(first.RefreshTokenHash, null, Tokens("3", now.AddMinutes(2)))).Should()
                .BeNull("舊的換發通行證已用過");
            (await repository.FindRotatedRefreshTokenGrantAsync(first.RefreshTokenHash)).Should().Be(grantId);
            (await repository.FindRotatedRefreshTokenGrantAsync(second.RefreshTokenHash)).Should().BeNull();

            await repository.TouchGrantAsync(grantId, now.AddMinutes(1), TimeSpan.FromMinutes(5));
            var grants = await repository.ListActiveGrantsAsync(userId);
            grants.Should().ContainSingle();
            grants[0].ClientName.Should().Be("Claude");
            grants[0].LastUsedAt.Should().NotBeNull();
            (await repository.ListActiveGrantsAsync(otherUserId)).Should().BeEmpty();

            (await repository.RevokeGrantAsync(grantId, otherUserId, now)).Should().BeFalse("不能撤銷別人的連線");
            (await repository.RevokeGrantAsync(grantId, userId, now)).Should().BeTrue();
            (await repository.FindActiveAccessTokenAsync(second.AccessTokenHash, now.AddMinutes(1))).Should().BeNull("連線撤銷後通行證失效");
            (await repository.RotateRefreshTokenAsync(second.RefreshTokenHash, ClientId, Tokens("4", now.AddMinutes(2)))).Should().BeNull();
        }
        finally
        {
            await DeleteUserAsync(factory, userId);
            await DeleteUserAsync(factory, otherUserId);
        }
    }

    /// <summary>
    /// 多租戶外鍵：通行證不能掛在別人的連線底下（(grant_id, user_id) 複合外鍵）。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TokenCannotPointAtAnotherUsersGrant()
    {
        var factory = CreateFactory();
        var repository = new OAuthRepository(factory);
        var userId = await SeedUserAsync(factory);
        var otherUserId = await SeedUserAsync(factory);
        var now = DateTimeOffset.UtcNow;

        try
        {
            var codeHash = Hash("fk-code");
            await repository.InsertAuthorizationCodeAsync(new OAuthAuthorizationCodeDataModel
            {
                CodeHash = codeHash, UserId = userId, ClientId = ClientId, ClientName = "Claude",
                RedirectUri = "https://claude.ai/cb", CodeChallenge = new string('a', 43),
                Scope = "keel:read", Resource = Resource, ExpiresAt = now.AddSeconds(60),
            });
            var grantId = await repository.CreateGrantWithTokensAsync(
                (await repository.RedeemAuthorizationCodeAsync(codeHash, now))!, Tokens("fk", now));

            await using var connection = await factory.CreateOpenConnectionAsync();
            var insert = () => connection.ExecuteAsync("""
                INSERT INTO oauth_tokens (token_hash, grant_id, user_id, kind, expires_at)
                VALUES (@Hash, @GrantId, @OtherUserId, 'access', now() + interval '1 hour');
                """, new { Hash = Hash("fk-evil"), GrantId = grantId, OtherUserId = otherUserId });

            (await insert.Should().ThrowAsync<PostgresException>()).Which.SqlState.Should().Be("23503");
        }
        finally
        {
            await DeleteUserAsync(factory, userId);
            await DeleteUserAsync(factory, otherUserId);
        }
    }

    private static OAuthTokenIssueCondition Tokens(string seed, DateTimeOffset now) => new()
    {
        AccessTokenHash = Hash("access-" + seed),
        AccessExpiresAt = now.AddHours(1),
        RefreshTokenHash = Hash("refresh-" + seed),
        RefreshExpiresAt = now.AddDays(30),
        IssuedAt = now,
    };

    private static string Hash(string seed)
        => Services.OAuth.OAuthTokenHelper.Hash(seed + "-" + Guid.NewGuid().ToString("N"));

    private static IDbConnectionFactory CreateFactory()
    {
        var connectionString = Environment.GetEnvironmentVariable(RequiresTestDatabaseFactAttribute.ConnectionStringVariable)
            ?? throw new InvalidOperationException("未設定測試資料庫。");
        return new NpgsqlConnectionFactory(Options.Create(new DatabaseOptions { ConnectionString = connectionString }));
    }

    private static async Task<long> SeedUserAsync(IDbConnectionFactory factory)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<long>("""
            INSERT INTO users (email, password_hash, display_name, is_admin)
            VALUES (@Email, 'not-a-real-hash', 'OAuth Test', false)
            RETURNING id;
            """, new { Email = $"oauth-itest-{Guid.NewGuid():N}@example.invalid" });
    }

    private static async Task DeleteUserAsync(IDbConnectionFactory factory, long userId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync("DELETE FROM users WHERE id = @UserId;", new { UserId = userId });
    }
}
