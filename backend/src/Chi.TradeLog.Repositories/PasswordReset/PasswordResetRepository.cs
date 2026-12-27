using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.PasswordReset;

/// <summary>
/// 以 Dapper 實作的密碼重設 token Repository。
/// </summary>
public class PasswordResetRepository : IPasswordResetRepository
{
    private readonly IDbConnectionFactory _connectionFactory;

    private const string Columns = """
        id           AS Id,
        user_id      AS UserId,
        token_hash   AS TokenHash,
        requested_at AS RequestedAt,
        issued_at    AS IssuedAt,
        expires_at   AS ExpiresAt,
        used_at      AS UsedAt
        """;

    /// <summary>
    /// 建立密碼重設 token Repository。
    /// </summary>
    public PasswordResetRepository(IDbConnectionFactory connectionFactory)
    {
        _connectionFactory = connectionFactory;
    }

    /// <summary>
    /// 取得指定使用者尚待處理的申請（<c>token_hash IS NULL</c> 且 <c>used_at IS NULL</c>）；無則回傳 <c>null</c>。
    /// </summary>
    public async Task<PasswordResetTokenDataModel?> GetPendingByUserAsync(
        long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition($"""
            SELECT {Columns} FROM password_reset_tokens
            WHERE user_id = @UserId AND token_hash IS NULL AND used_at IS NULL
            ORDER BY requested_at
            LIMIT 1;
            """, new { UserId = userId }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<PasswordResetTokenDataModel>(command);
    }

    /// <summary>
    /// 新增一筆待處理申請（token_hash 為 NULL）。
    /// </summary>
    public async Task InsertRequestAsync(
        long userId, DateTimeOffset requestedAt, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            INSERT INTO password_reset_tokens (user_id, requested_at)
            VALUES (@UserId, @RequestedAt);
            """, new { UserId = userId, RequestedAt = requestedAt }, cancellationToken: cancellationToken);
        await connection.ExecuteAsync(command);
    }

    /// <summary>
    /// 列出所有待處理申請（join users 取 email／顯示名稱），依申請時間排序。
    /// </summary>
    public async Task<IReadOnlyList<PasswordResetRequestDataModel>> ListPendingAsync(
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            SELECT p.user_id      AS UserId,
                   u.email        AS Email,
                   u.display_name AS DisplayName,
                   p.requested_at AS RequestedAt
            FROM password_reset_tokens p
            JOIN users u ON u.id = p.user_id
            WHERE p.token_hash IS NULL AND p.used_at IS NULL
            ORDER BY p.requested_at;
            """, cancellationToken: cancellationToken);
        var rows = await connection.QueryAsync<PasswordResetRequestDataModel>(command);
        return rows.AsList();
    }

    /// <summary>
    /// 將既有的待處理申請補上 token（發放）：填入雜湊／發放時間／到期時間。
    /// </summary>
    public async Task IssueAsync(
        long id, string tokenHash, DateTimeOffset issuedAt, DateTimeOffset expiresAt,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            UPDATE password_reset_tokens
            SET token_hash = @TokenHash, issued_at = @IssuedAt, expires_at = @ExpiresAt
            WHERE id = @Id;
            """, new { Id = id, TokenHash = tokenHash, IssuedAt = issuedAt, ExpiresAt = expiresAt },
            cancellationToken: cancellationToken);
        await connection.ExecuteAsync(command);
    }

    /// <summary>
    /// 直接新增一筆已發放的申請（使用者無待處理申請時使用）。
    /// </summary>
    public async Task InsertIssuedAsync(
        long userId, DateTimeOffset requestedAt, string tokenHash, DateTimeOffset issuedAt, DateTimeOffset expiresAt,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition("""
            INSERT INTO password_reset_tokens (user_id, requested_at, token_hash, issued_at, expires_at)
            VALUES (@UserId, @RequestedAt, @TokenHash, @IssuedAt, @ExpiresAt);
            """,
            new { UserId = userId, RequestedAt = requestedAt, TokenHash = tokenHash, IssuedAt = issuedAt, ExpiresAt = expiresAt },
            cancellationToken: cancellationToken);
        await connection.ExecuteAsync(command);
    }

    /// <summary>
    /// 依 token 雜湊取得申請（供重設密碼比對）；找不到時回傳 <c>null</c>。
    /// </summary>
    public async Task<PasswordResetTokenDataModel?> GetByTokenHashAsync(
        string tokenHash, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(
            $"SELECT {Columns} FROM password_reset_tokens WHERE token_hash = @TokenHash;",
            new { TokenHash = tokenHash }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<PasswordResetTokenDataModel>(command);
    }

    /// <summary>
    /// 標記指定申請為已使用（填入 used_at）。
    /// </summary>
    public async Task MarkUsedAsync(long id, DateTimeOffset usedAt, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(
            "UPDATE password_reset_tokens SET used_at = @UsedAt WHERE id = @Id;",
            new { Id = id, UsedAt = usedAt }, cancellationToken: cancellationToken);
        await connection.ExecuteAsync(command);
    }
}
