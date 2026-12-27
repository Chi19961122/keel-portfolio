using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.AccountTransactions;

/// <summary>
/// 以 Dapper 實作的資金帳本流水 Repository。
/// 所有查詢與寫入皆以 user_id 為範圍（多租戶隔離）；金額符號由 Service 決定，此層照存。
/// </summary>
public class AccountTransactionRepository : IAccountTransactionRepository
{
    private readonly IDbConnectionFactory _connectionFactory;

    // snake_case 欄位以 AS 明確對應到 DataModel 的 PascalCase 屬性。
    private const string SelectColumns = """
        id          AS Id,
        user_id     AS UserId,
        account_id  AS AccountId,
        type        AS Type,
        amount      AS Amount,
        occurred_on AS OccurredOn,
        note        AS Note
        """;

    private const string SelectByUserSql = $"""
        SELECT {SelectColumns}
        FROM account_transactions
        WHERE user_id = @UserId
        ORDER BY occurred_on DESC, id DESC;
        """;

    private const string SelectByUserAndAccountsSql = $"""
        SELECT {SelectColumns}
        FROM account_transactions
        WHERE user_id = @UserId AND account_id = ANY(@AccountIds)
        ORDER BY occurred_on DESC, id DESC;
        """;

    private const string SelectByIdSql = $"""
        SELECT {SelectColumns}
        FROM account_transactions
        WHERE id = @Id AND user_id = @UserId;
        """;

    private const string InsertSql = """
        INSERT INTO account_transactions
            (user_id, account_id, type, amount, occurred_on, note)
        VALUES
            (@UserId, @AccountId, @Type, @Amount, @OccurredOn, @Note)
        RETURNING id;
        """;

    private const string UpdateSql = """
        UPDATE account_transactions SET
            type = @Type,
            amount = @Amount,
            occurred_on = @OccurredOn,
            note = @Note,
            updated_at = now()
        WHERE id = @Id AND user_id = @UserId;
        """;

    private const string DeleteSql = "DELETE FROM account_transactions WHERE id = @Id AND user_id = @UserId;";

    private const string ExistsForAccountSql = """
        SELECT EXISTS(
            SELECT 1 FROM account_transactions
            WHERE user_id = @userId AND account_id = @accountId);
        """;

    // 平台底下任一帳戶有流水即成立；join 條件帶 user_id，避免跨租戶比對。
    private const string ExistsForPlatformSql = """
        SELECT EXISTS(
            SELECT 1
            FROM account_transactions AS t
            JOIN accounts AS a ON a.user_id = t.user_id AND a.id = t.account_id
            WHERE t.user_id = @userId AND a.platform_id = @platformId);
        """;

    /// <summary>
    /// 建立資金帳本流水 Repository。
    /// </summary>
    public AccountTransactionRepository(IDbConnectionFactory connectionFactory)
    {
        _connectionFactory = connectionFactory;
    }

    /// <summary>
    /// 依使用者（可選帳戶清單）查詢流水，依發生日期由新到舊排序。
    /// </summary>
    public async Task<IReadOnlyList<AccountTransactionDataModel>> GetByConditionAsync(
        AccountTransactionQueryCondition condition,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        // 未指定帳戶時查該使用者全部流水（資金帳本頁的預設檢視）。
        var command = condition.AccountIds.Count == 0
            ? new CommandDefinition(SelectByUserSql, new { condition.UserId }, cancellationToken: cancellationToken)
            : new CommandDefinition(
                SelectByUserAndAccountsSql,
                new { condition.UserId, AccountIds = condition.AccountIds.ToArray() },
                cancellationToken: cancellationToken);

        var rows = await connection.QueryAsync<AccountTransactionDataModel>(command);
        return rows.AsList();
    }

    /// <summary>
    /// 依主鍵取得指定使用者的單筆流水；找不到（或不屬於該使用者）時回傳 <c>null</c>。
    /// </summary>
    public async Task<AccountTransactionDataModel?> GetByIdAsync(long id, long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(
            SelectByIdSql, new { Id = id, UserId = userId }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<AccountTransactionDataModel>(command);
    }

    /// <summary>
    /// 新增一筆流水（含 user_id），回傳新產生的主鍵。
    /// </summary>
    public Task<long> InsertAsync(AccountTransactionDataModel transaction, CancellationToken cancellationToken = default, Guid? requestId = null)
        => LedgerWrite.ExecuteAsync(_connectionFactory, transaction.UserId, requestId, "transaction", transaction,
            (connection, tx) => connection.ExecuteScalarAsync<long>(new CommandDefinition(
                InsertSql, transaction, tx, cancellationToken: cancellationToken)), cancellationToken);

    /// <summary>
    /// 更新指定流水（僅限資料所屬使用者），回傳受影響的列數。
    /// </summary>
    public async Task<int> UpdateAsync(AccountTransactionDataModel transaction, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(UpdateSql, transaction, cancellationToken: cancellationToken);
        return await connection.ExecuteAsync(command);
    }

    /// <summary>
    /// 刪除指定使用者的指定流水，回傳受影響的列數。
    /// </summary>
    public async Task<int> DeleteAsync(long id, long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(
            DeleteSql, new { Id = id, UserId = userId }, cancellationToken: cancellationToken);
        return await connection.ExecuteAsync(command);
    }

    /// <summary>
    /// 判斷指定使用者的指定帳戶底下是否有流水（刪除保護用）。
    /// </summary>
    public async Task<bool> ExistsForAccountAsync(long userId, string accountId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteScalarAsync<bool>(new CommandDefinition(
            ExistsForAccountSql, new { userId, accountId }, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 判斷指定使用者的指定平台底下（任一帳戶）是否有流水（刪除保護用）。
    /// </summary>
    public async Task<bool> ExistsForPlatformAsync(long userId, string platformId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteScalarAsync<bool>(new CommandDefinition(
            ExistsForPlatformSql, new { userId, platformId }, cancellationToken: cancellationToken));
    }
}
