using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.DailySummary;

/// <summary>
/// 以 Dapper 實作的每日總結 Repository。所有查詢與寫入皆以 user_id 為範圍（多租戶隔離）。
/// </summary>
public class DailySummaryRepository : IDailySummaryRepository
{
    private readonly IDbConnectionFactory _connectionFactory;

    // feed 依日期由新到舊；含 notes 供 Service 計算純文字摘要。
    private const string SelectAllByUserSql = """
        SELECT user_id    AS UserId,
               entry_date AS EntryDate,
               mood       AS Mood,
               notes      AS Notes
        FROM daily_summaries
        WHERE user_id = @UserId
        ORDER BY entry_date DESC;
        """;

    private const string SelectSql = """
        SELECT user_id    AS UserId,
               entry_date AS EntryDate,
               mood       AS Mood,
               notes      AS Notes
        FROM daily_summaries
        WHERE user_id = @UserId AND entry_date = @EntryDate;
        """;

    private const string UpsertSql = """
        INSERT INTO daily_summaries (user_id, entry_date, mood, notes, updated_at)
        VALUES (@UserId, @EntryDate, @Mood, @Notes, now())
        ON CONFLICT (user_id, entry_date) DO UPDATE SET
            mood = EXCLUDED.mood,
            notes = EXCLUDED.notes,
            updated_at = now();
        """;

    /// <summary>
    /// 建立每日總結 Repository。
    /// </summary>
    public DailySummaryRepository(IDbConnectionFactory connectionFactory)
    {
        _connectionFactory = connectionFactory;
    }

    /// <summary>
    /// 取得指定使用者的全部每日總結（依日期由新到舊）。含 notes 供上層計算摘要。
    /// </summary>
    public async Task<IReadOnlyList<DailySummaryDataModel>> GetAllByUserAsync(
        long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(
            SelectAllByUserSql, new { UserId = userId }, cancellationToken: cancellationToken);
        var rows = await connection.QueryAsync<DailySummaryDataModel>(command);
        return rows.AsList();
    }

    /// <summary>
    /// 依使用者/日期取得單日總結；找不到時回傳 <c>null</c>。
    /// </summary>
    public async Task<DailySummaryDataModel?> GetAsync(
        long userId, DateOnly date, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(
            SelectSql, new { UserId = userId, EntryDate = date }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<DailySummaryDataModel>(command);
    }

    /// <summary>
    /// 新增或更新單日總結（upsert，衝突鍵含 user_id）。
    /// </summary>
    public async Task UpsertAsync(DailySummaryDataModel summary, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(UpsertSql, summary, cancellationToken: cancellationToken);
        await connection.ExecuteAsync(command);
    }
}
