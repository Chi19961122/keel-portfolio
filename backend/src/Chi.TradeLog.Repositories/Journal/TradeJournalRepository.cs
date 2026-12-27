using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.Journal;

/// <summary>
/// 以 Dapper 實作的逐筆交易筆記 Repository。所有查詢與寫入皆以 user_id 為範圍（多租戶隔離）。
/// <para>
/// <b>歸屬與 oracle</b>：<c>trade_id</c> 是循序 bigint、可被枚舉。讀取與寫入都以**單一語句**同時比對
/// <c>trade_id</c> 與 <c>user_id</c>，「不存在」與「別人的」在本層無從區分，上層因此只能回同一個 404。
/// 禁止改成「先查存在、再比對 user_id」的兩段式寫法——那會讓兩種情況可被區分，也有競態。
/// </para>
/// </summary>
public class TradeJournalRepository : ITradeJournalRepository
{
    private readonly IDbConnectionFactory _connectionFactory;

    private const string SelectSql = """
        SELECT trade_id       AS TradeId,
               user_id        AS UserId,
               notes          AS Notes,
               emotions       AS Emotions,
               mistakes::text AS Mistakes
        FROM trade_journals
        WHERE trade_id = @TradeId AND user_id = @UserId;
        """;

    // join trades 時兩邊都帶 user_id（計畫設計 4）。供 GET /api/journal/trades（Service 去掉 notes）與
    // 全資料匯出 GET /api/export（含完整 notes，計畫 S2）共用；**只讀 trade_journals，不 union 凍結表／legacy**。
    // 注意：join 條件 t.user_id = tj.user_id ＋ 複合外鍵讓 WHERE 兩側互為備援——單拿掉其中一側是等價變更，
    // 兩側都拿掉時 ExportTradeJournalTests／TradeJournal_GetAll_ReturnsOnlyOwnNotes 會紅（mutation 已驗）。
    private const string SelectAllByUserSql = """
        SELECT tj.trade_id       AS TradeId,
               t.account_id      AS AccountId,
               t.symbol          AS Symbol,
               t.traded_on       AS TradedOn,
               tj.notes          AS Notes,
               tj.emotions       AS Emotions,
               tj.mistakes::text AS Mistakes
        FROM trade_journals tj
        JOIN trades t ON t.id = tj.trade_id AND t.user_id = tj.user_id
        WHERE tj.user_id = @UserId AND t.user_id = @UserId
        ORDER BY t.traded_on, tj.trade_id;
        """;

    // **upsert 形狀是安全關鍵（計畫設計 3）**：
    // - 主防線是 SELECT 的 `t.user_id = @UserId`——別人的 tradeId 不產生任何列 → 影響 0 列 → 404。
    // - 複合外鍵擋不住 ON CONFLICT DO UPDATE 分支（更新既有列時不檢查外鍵），所以 DO UPDATE 帶
    //   `WHERE trade_journals.user_id = EXCLUDED.user_id` 作為備援；SELECT 條件存在時它恆真，但不得刪除。
    // - **永不 SET user_id／trade_id**：歸屬一旦寫入就不得被任何寫入改掉。
    // - source_journal_entry_id 不在 INSERT 欄位中：新筆記為 NULL；更新回填過的筆記時保留原值，
    //   刪交易時才清得到它承接的凍結副本。
    private const string UpsertSql = """
        INSERT INTO trade_journals (user_id, trade_id, notes, emotions, mistakes, updated_at)
        SELECT @UserId, t.id, @Notes, @Emotions, @Mistakes::jsonb, now()
        FROM trades t
        WHERE t.id = @TradeId AND t.user_id = @UserId
        ON CONFLICT (trade_id) DO UPDATE SET
            notes = EXCLUDED.notes,
            emotions = EXCLUDED.emotions,
            mistakes = EXCLUDED.mistakes,
            updated_at = now()
        WHERE trade_journals.user_id = EXCLUDED.user_id;
        """;

    /// <summary>
    /// 建立逐筆交易筆記 Repository。
    /// </summary>
    public TradeJournalRepository(IDbConnectionFactory connectionFactory)
    {
        _connectionFactory = connectionFactory;
    }

    /// <summary>
    /// 依交易 id ＋ 使用者 id 取得筆記；不存在或不屬於該使用者一律回傳 <c>null</c>。
    /// </summary>
    public async Task<TradeJournalDataModel?> GetAsync(
        TradeJournalCondition condition, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(
            SelectSql, new { condition.TradeId, condition.UserId }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<TradeJournalDataModel>(command);
    }

    /// <summary>
    /// 新增或更新筆記（單一語句同時完成歸屬檢查與寫入），回傳受影響列數；0 代表交易不存在或不屬於該使用者。
    /// </summary>
    public async Task<int> UpsertAsync(TradeJournalDataModel journal, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(
            UpsertSql,
            new { journal.UserId, journal.TradeId, journal.Notes, journal.Emotions, journal.Mistakes },
            cancellationToken: cancellationToken);
        return await connection.ExecuteAsync(command);
    }

    /// <summary>
    /// 取得指定使用者的全部交易筆記（含 notes），依交易日期由舊到新排序。
    /// </summary>
    public async Task<IReadOnlyList<TradeJournalListItemDataModel>> GetAllByUserAsync(
        long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(
            SelectAllByUserSql, new { UserId = userId }, cancellationToken: cancellationToken);
        var rows = await connection.QueryAsync<TradeJournalListItemDataModel>(command);
        return rows.AsList();
    }
}
