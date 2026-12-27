using System.Data.Common;
using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.OAuth;

/// <summary>
/// 以 Dapper 實作的 MCP OAuth Repository。
/// </summary>
public class OAuthRepository : IOAuthRepository
{
    private readonly IDbConnectionFactory _connectionFactory;

    private const string CodeColumns = """
        code_hash      AS CodeHash,
        user_id        AS UserId,
        client_id      AS ClientId,
        client_name    AS ClientName,
        redirect_uri   AS RedirectUri,
        code_challenge AS CodeChallenge,
        scope          AS Scope,
        resource       AS Resource,
        expires_at     AS ExpiresAt,
        used_at        AS UsedAt,
        grant_id       AS GrantId
        """;

    private const string IdentityColumns = """
        g.id           AS GrantId,
        g.user_id      AS UserId,
        u.email        AS Email,
        u.display_name AS DisplayName,
        u.is_demo      AS IsDemo,
        g.client_id    AS ClientId,
        g.scope        AS Scope,
        g.resource     AS Resource,
        g.last_used_at AS LastUsedAt
        """;

    /// <summary>
    /// 建立 MCP OAuth Repository。
    /// </summary>
    public OAuthRepository(IDbConnectionFactory connectionFactory)
    {
        _connectionFactory = connectionFactory;
    }

    /// <summary>
    /// 新增一次性授權碼，並順手清掉該使用者已過期的授權碼。
    /// </summary>
    public async Task InsertAuthorizationCodeAsync(OAuthAuthorizationCodeDataModel code, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            DELETE FROM oauth_authorization_codes
            WHERE user_id = @UserId AND expires_at < now() - interval '1 day';

            INSERT INTO oauth_authorization_codes
                (code_hash, user_id, client_id, client_name, redirect_uri, code_challenge, scope, resource, expires_at)
            VALUES
                (@CodeHash, @UserId, @ClientId, @ClientName, @RedirectUri, @CodeChallenge, @Scope, @Resource, @ExpiresAt);
            """, code, cancellationToken: cancellationToken);
        await connection.ExecuteAsync(command);
    }

    /// <summary>
    /// 兌換授權碼：尚未使用且未過期時，原子地標記為已使用並回傳；否則回傳 <c>null</c>。
    /// </summary>
    public async Task<OAuthAuthorizationCodeDataModel?> RedeemAuthorizationCodeAsync(
        string codeHash,
        DateTimeOffset now,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition($"""
            UPDATE oauth_authorization_codes SET used_at = @Now
            WHERE code_hash = @CodeHash AND used_at IS NULL AND expires_at > @Now
            RETURNING {CodeColumns};
            """, new { CodeHash = codeHash, Now = now }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<OAuthAuthorizationCodeDataModel>(command);
    }

    /// <summary>
    /// 以雜湊找出授權碼（不論是否已使用或過期）。
    /// </summary>
    public async Task<OAuthAuthorizationCodeDataModel?> FindAuthorizationCodeAsync(string codeHash, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition($"""
            SELECT {CodeColumns} FROM oauth_authorization_codes WHERE code_hash = @CodeHash;
            """, new { CodeHash = codeHash }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<OAuthAuthorizationCodeDataModel>(command);
    }

    /// <summary>
    /// 以已兌換的授權碼建立連線並發放第一組通行證（同一個交易），回傳連線 ID。
    /// </summary>
    public async Task<long> CreateGrantWithTokensAsync(
        OAuthAuthorizationCodeDataModel code,
        OAuthTokenIssueCondition tokens,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var grantId = await connection.ExecuteScalarAsync<long>(new CommandDefinition("""
            INSERT INTO oauth_grants (user_id, client_id, client_name, scope, resource, created_at)
            VALUES (@UserId, @ClientId, @ClientName, @Scope, @Resource, @IssuedAt)
            RETURNING id;
            """,
            new { code.UserId, code.ClientId, code.ClientName, code.Scope, code.Resource, tokens.IssuedAt },
            transaction, cancellationToken: cancellationToken));

        await connection.ExecuteAsync(new CommandDefinition("""
            UPDATE oauth_authorization_codes SET grant_id = @GrantId WHERE code_hash = @CodeHash;
            """, new { GrantId = grantId, code.CodeHash }, transaction, cancellationToken: cancellationToken));

        await InsertTokensAsync(connection, transaction, grantId, code.UserId, tokens, cancellationToken);

        await transaction.CommitAsync(cancellationToken);
        return grantId;
    }

    /// <summary>
    /// 輪替換發通行證：舊的尚未用過、未過期、連線有效（且客戶端相符）時，標記為已用並發放新的一組（同一個交易）。
    /// </summary>
    public async Task<OAuthTokenIdentityDataModel?> RotateRefreshTokenAsync(
        string refreshTokenHash,
        string? clientId,
        OAuthTokenIssueCondition tokens,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        // 以 UPDATE … RETURNING 原子地「用掉」舊的換發通行證：兩個請求同時拿同一張來換，只有一個會成功。
        var grant = await connection.QuerySingleOrDefaultAsync<ConsumedRefreshToken>(new CommandDefinition("""
            UPDATE oauth_tokens t SET rotated_at = @IssuedAt
            FROM oauth_grants g
            WHERE t.token_hash = @Hash
              AND t.kind = 'refresh'
              AND t.rotated_at IS NULL
              AND t.expires_at > @IssuedAt
              AND g.id = t.grant_id AND g.user_id = t.user_id
              AND g.revoked_at IS NULL
              AND (@ClientId::text IS NULL OR g.client_id = @ClientId)
            RETURNING t.grant_id AS GrantId, t.user_id AS UserId;
            """, new { Hash = refreshTokenHash, ClientId = clientId, tokens.IssuedAt }, transaction, cancellationToken: cancellationToken));

        if (grant is null)
        {
            await transaction.RollbackAsync(cancellationToken);
            return null;
        }

        // 清掉這個連線早已過期的通行證，避免資料表無限長大。
        await connection.ExecuteAsync(new CommandDefinition("""
            DELETE FROM oauth_tokens
            WHERE grant_id = @GrantId AND user_id = @UserId AND expires_at < @IssuedAt - interval '1 day';
            """, new { grant.GrantId, grant.UserId, tokens.IssuedAt }, transaction, cancellationToken: cancellationToken));

        await InsertTokensAsync(connection, transaction, grant.GrantId, grant.UserId, tokens, cancellationToken);

        var identity = await connection.QuerySingleAsync<OAuthTokenIdentityDataModel>(new CommandDefinition($"""
            SELECT {IdentityColumns}
            FROM oauth_grants g
            JOIN users u ON u.id = g.user_id
            WHERE g.id = @GrantId AND g.user_id = @UserId;
            """, new { grant.GrantId, grant.UserId }, transaction, cancellationToken: cancellationToken));

        await transaction.CommitAsync(cancellationToken);
        return identity;
    }

    /// <summary>
    /// 若換發通行證存在且已用過（被重用），回傳其連線 ID；否則回傳 <c>null</c>。
    /// </summary>
    public async Task<long?> FindRotatedRefreshTokenGrantAsync(string refreshTokenHash, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            SELECT grant_id FROM oauth_tokens
            WHERE token_hash = @Hash AND kind = 'refresh' AND rotated_at IS NOT NULL;
            """, new { Hash = refreshTokenHash }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<long?>(command);
    }

    /// <summary>
    /// 以雜湊找出有效的存取通行證與使用者身分；找不到回傳 <c>null</c>。
    /// </summary>
    public async Task<OAuthTokenIdentityDataModel?> FindActiveAccessTokenAsync(
        string accessTokenHash,
        DateTimeOffset now,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition($"""
            SELECT {IdentityColumns}
            FROM oauth_tokens t
            JOIN oauth_grants g ON g.id = t.grant_id AND g.user_id = t.user_id
            JOIN users u ON u.id = g.user_id
            WHERE t.token_hash = @Hash
              AND t.kind = 'access'
              AND t.expires_at > @Now
              AND g.revoked_at IS NULL;
            """, new { Hash = accessTokenHash, Now = now }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<OAuthTokenIdentityDataModel>(command);
    }

    /// <summary>
    /// 更新連線最後使用時間（只在距上次超過 <paramref name="minInterval"/> 時才寫入）。
    /// </summary>
    public async Task TouchGrantAsync(long grantId, DateTimeOffset usedAt, TimeSpan minInterval, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            UPDATE oauth_grants SET last_used_at = @UsedAt
            WHERE id = @Id AND (last_used_at IS NULL OR last_used_at < @Threshold);
            """, new { Id = grantId, UsedAt = usedAt, Threshold = usedAt - minInterval }, cancellationToken: cancellationToken);
        await connection.ExecuteAsync(command);
    }

    /// <summary>
    /// 列出使用者尚未中斷的連線，新的在前。
    /// </summary>
    public async Task<IReadOnlyList<OAuthGrantDataModel>> ListActiveGrantsAsync(long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            SELECT id           AS Id,
                   user_id      AS UserId,
                   client_id    AS ClientId,
                   client_name  AS ClientName,
                   scope        AS Scope,
                   created_at   AS CreatedAt,
                   last_used_at AS LastUsedAt
            FROM oauth_grants
            WHERE user_id = @UserId AND revoked_at IS NULL
            ORDER BY created_at DESC, id DESC;
            """, new { UserId = userId }, cancellationToken: cancellationToken);
        var rows = await connection.QueryAsync<OAuthGrantDataModel>(command);
        return rows.AsList();
    }

    /// <summary>
    /// 使用者中斷自己的一個連線。
    /// </summary>
    public async Task<bool> RevokeGrantAsync(long grantId, long userId, DateTimeOffset revokedAt, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            UPDATE oauth_grants SET revoked_at = @RevokedAt
            WHERE id = @Id AND user_id = @UserId AND revoked_at IS NULL;
            """, new { Id = grantId, UserId = userId, RevokedAt = revokedAt }, cancellationToken: cancellationToken);
        return await connection.ExecuteAsync(command) == 1;
    }

    /// <summary>
    /// 系統撤銷連線（偵測到授權碼或換發通行證被重用時）。
    /// </summary>
    public async Task RevokeGrantBySystemAsync(long grantId, DateTimeOffset revokedAt, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            UPDATE oauth_grants SET revoked_at = @RevokedAt WHERE id = @Id AND revoked_at IS NULL;
            """, new { Id = grantId, RevokedAt = revokedAt }, cancellationToken: cancellationToken);
        await connection.ExecuteAsync(command);
    }

    private static async Task InsertTokensAsync(
        DbConnection connection,
        DbTransaction transaction,
        long grantId,
        long userId,
        OAuthTokenIssueCondition tokens,
        CancellationToken cancellationToken)
    {
        await connection.ExecuteAsync(new CommandDefinition("""
            INSERT INTO oauth_tokens (token_hash, grant_id, user_id, kind, created_at, expires_at)
            VALUES (@AccessTokenHash, @GrantId, @UserId, 'access', @IssuedAt, @AccessExpiresAt),
                   (@RefreshTokenHash, @GrantId, @UserId, 'refresh', @IssuedAt, @RefreshExpiresAt);
            """,
            new
            {
                tokens.AccessTokenHash,
                tokens.AccessExpiresAt,
                tokens.RefreshTokenHash,
                tokens.RefreshExpiresAt,
                tokens.IssuedAt,
                GrantId = grantId,
                UserId = userId,
            },
            transaction, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 被用掉的換發通行證所屬的連線（只在輪替時使用）。
    /// </summary>
    private class ConsumedRefreshToken
    {
        /// <summary>
        /// 連線 ID。
        /// </summary>
        public long GrantId { get; set; }

        /// <summary>
        /// 使用者 ID。
        /// </summary>
        public long UserId { get; set; }
    }
}
