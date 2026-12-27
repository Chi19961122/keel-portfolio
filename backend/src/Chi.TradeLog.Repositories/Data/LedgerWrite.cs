using System.Security.Cryptography;
using System.Text.Json;
using Chi.TradeLog.Common;
using Dapper;
using Npgsql;

namespace Chi.TradeLog.Repositories.Data;

/// <summary>
/// 利用 PostgreSQL 唯一鍵序列化同一使用者的同一項寫入。回執與資料共用資料庫交易。
/// </summary>
internal static class LedgerWrite
{
    private const string ReserveSql = """
        INSERT INTO write_receipts (user_id, request_id, operation, payload_hash)
        VALUES (@UserId, @RequestId, @Operation, @Hash)
        ON CONFLICT (user_id, request_id) DO NOTHING;
        """;

    // 另一個連線可能在上一步等待對方提交。獨立的下一個指令才看得到剛提交的回執。
    // 已編輯或刪除的單筆紀錄不能用舊輸入還原，也不能把舊輸入當成目前內容回傳。
    private const string ReplaySql = """
        SELECT r.result
        FROM write_receipts r
        WHERE r.user_id = @UserId AND r.request_id = @RequestId
          AND r.operation = @Operation AND r.payload_hash = @Hash
          AND (r.operation = 'import'
            OR (r.operation = 'trade' AND EXISTS (
                SELECT 1 FROM trades t WHERE t.user_id = r.user_id AND t.id = r.result AND t.updated_at = t.created_at))
            OR (r.operation = 'transaction' AND EXISTS (
                SELECT 1 FROM account_transactions a WHERE a.user_id = r.user_id AND a.id = r.result AND a.updated_at = a.created_at)));
        """;

    private const string CompleteSql = """
        UPDATE write_receipts SET result = @Result
        WHERE user_id = @UserId AND request_id = @RequestId AND result IS NULL;
        """;

    /// <summary>
    /// 先取得請求的寫入權，再執行新增。相同操作及內容重試直接取得原主鍵或匯入筆數。
    /// 只使用伺服器準備寫入的欄位產生摘要，不將原始資料存入回執。
    /// </summary>
    internal static async Task<long> ExecuteAsync<T>(
        IDbConnectionFactory factory, long userId, Guid? requestId, string operation, T payload,
        Func<NpgsqlConnection, NpgsqlTransaction, Task<long>> insert, CancellationToken cancellationToken)
    {
        await using var connection = await factory.CreateOpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        if (requestId.HasValue)
        {
            var hash = SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(payload));
            var args = new { userId, requestId, operation, hash };
            var reserved = await connection.ExecuteAsync(new CommandDefinition(
                ReserveSql, args, transaction, cancellationToken: cancellationToken));
            if (reserved == 0)
            {
                var previous = await connection.QuerySingleOrDefaultAsync<long?>(new CommandDefinition(
                    ReplaySql, args, transaction, cancellationToken: cancellationToken));
                await transaction.CommitAsync(cancellationToken);
                return previous ?? throw new WriteConflictException();
            }
        }

        var result = await insert(connection, transaction);
        if (requestId.HasValue)
        {
            var affected = await connection.ExecuteAsync(new CommandDefinition(
                CompleteSql, new { userId, requestId, result }, transaction, cancellationToken: cancellationToken));
            if (affected != 1) throw new InvalidOperationException("無法完成寫入回執，取消本次寫入。");
        }
        await transaction.CommitAsync(cancellationToken);
        return result;
    }
}
