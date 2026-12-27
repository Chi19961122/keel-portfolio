using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.ApiTokens;

/// <summary>
/// 以 Dapper 實作的個人存取金鑰 Repository。
/// </summary>
public class ApiTokenRepository : IApiTokenRepository
{
    private readonly IDbConnectionFactory _connectionFactory;

    private const string Columns = """
        id           AS Id,
        user_id      AS UserId,
        name         AS Name,
        token_prefix AS TokenPrefix,
        created_at   AS CreatedAt,
        last_used_at AS LastUsedAt
        """;

    /// <summary>
    /// 建立個人存取金鑰 Repository。
    /// </summary>
    public ApiTokenRepository(IDbConnectionFactory connectionFactory)
    {
        _connectionFactory = connectionFactory;
    }

    /// <summary>
    /// 新增一把金鑰並回傳新增的列。
    /// </summary>
    public async Task<ApiTokenDataModel> InsertAsync(
        long userId,
        string name,
        string tokenHash,
        string tokenPrefix,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition($"""
            INSERT INTO api_tokens (user_id, name, token_hash, token_prefix)
            VALUES (@UserId, @Name, @TokenHash, @TokenPrefix)
            RETURNING {Columns};
            """,
            new { UserId = userId, Name = name, TokenHash = tokenHash, TokenPrefix = tokenPrefix },
            cancellationToken: cancellationToken);
        return await connection.QuerySingleAsync<ApiTokenDataModel>(command);
    }

    /// <summary>
    /// 列出使用者尚未撤銷的金鑰，新的在前。
    /// </summary>
    public async Task<IReadOnlyList<ApiTokenDataModel>> ListActiveAsync(long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition($"""
            SELECT {Columns} FROM api_tokens
            WHERE user_id = @UserId AND revoked_at IS NULL
            ORDER BY created_at DESC, id DESC;
            """, new { UserId = userId }, cancellationToken: cancellationToken);
        var rows = await connection.QueryAsync<ApiTokenDataModel>(command);
        return rows.AsList();
    }

    /// <summary>
    /// 計算使用者尚未撤銷的金鑰數量。
    /// </summary>
    public async Task<int> CountActiveAsync(long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            SELECT count(*)::int FROM api_tokens WHERE user_id = @UserId AND revoked_at IS NULL;
            """, new { UserId = userId }, cancellationToken: cancellationToken);
        return await connection.ExecuteScalarAsync<int>(command);
    }

    /// <summary>
    /// 撤銷使用者的一把金鑰；金鑰不存在、不屬於該使用者或已撤銷時回傳 <c>false</c>。
    /// </summary>
    public async Task<bool> RevokeAsync(long id, long userId, DateTimeOffset revokedAt, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            UPDATE api_tokens SET revoked_at = @RevokedAt
            WHERE id = @Id AND user_id = @UserId AND revoked_at IS NULL;
            """, new { Id = id, UserId = userId, RevokedAt = revokedAt }, cancellationToken: cancellationToken);
        return await connection.ExecuteAsync(command) == 1;
    }

    /// <summary>
    /// 以雜湊找出尚未撤銷的金鑰與使用者身分；找不到回傳 <c>null</c>。
    /// </summary>
    public async Task<ApiTokenIdentityDataModel?> FindActiveByHashAsync(string tokenHash, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            SELECT t.id           AS TokenId,
                   t.user_id      AS UserId,
                   u.email        AS Email,
                   u.display_name AS DisplayName,
                   u.is_demo      AS IsDemo,
                   t.last_used_at AS LastUsedAt
            FROM api_tokens t
            JOIN users u ON u.id = t.user_id
            WHERE t.token_hash = @TokenHash AND t.revoked_at IS NULL;
            """, new { TokenHash = tokenHash }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<ApiTokenIdentityDataModel>(command);
    }

    /// <summary>
    /// 更新最後使用時間（只在距上次超過 <paramref name="minInterval"/> 時才寫入）。
    /// </summary>
    public async Task TouchLastUsedAsync(long id, DateTimeOffset usedAt, TimeSpan minInterval, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            UPDATE api_tokens SET last_used_at = @UsedAt
            WHERE id = @Id AND (last_used_at IS NULL OR last_used_at < @Threshold);
            """, new { Id = id, UsedAt = usedAt, Threshold = usedAt - minInterval }, cancellationToken: cancellationToken);
        await connection.ExecuteAsync(command);
    }
}
