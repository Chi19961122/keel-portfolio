using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Text;
using Chi.TradeLog.Repositories.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.Trades;

/// <summary>
/// 以 Dapper 實作的交易 Repository。所有查詢與寫入皆以 user_id 為範圍（多租戶隔離）。
/// </summary>
public class TradeRepository : ITradeRepository
{
    private readonly IDbConnectionFactory _connectionFactory;

    // snake_case 欄位以 AS 明確對應到 DataModel 的 PascalCase 屬性。
    private const string SelectColumns = """
        id              AS Id,
        user_id         AS UserId,
        account_id      AS AccountId,
        symbol          AS Symbol,
        side            AS Side,
        entry_price     AS EntryPrice,
        exit_price      AS ExitPrice,
        quantity        AS Quantity,
        pnl             AS Pnl,
        pnl_source      AS PnlSource,
        traded_on       AS TradedOn,
        holding_minutes AS HoldingMinutes,
        tags            AS Tags,
        stop_loss       AS StopLoss,
        notes           AS Notes,
        charges         AS Charges,
        opened_at       AS OpenedAt,
        closed_at       AS ClosedAt
        """;

    private const string SelectByAccountsSql = $"""
        SELECT {SelectColumns}
        FROM trades
        WHERE user_id = @UserId AND account_id = ANY(@AccountIds)
        ORDER BY traded_on DESC, id DESC;
        """;

    // 僅筆記提醒需要排除已寫筆記的交易。使用複合歸屬與交易主鍵，同商品同日仍逐筆判斷。
    private const string SelectMissingJournalSql = $"""
        SELECT {SelectColumns}
        FROM trades AS t
        WHERE t.user_id = @UserId AND t.account_id = ANY(@AccountIds)
          AND t.traded_on = @MissingJournalOn
          AND NOT EXISTS (
              SELECT 1 FROM trade_journals AS j
              WHERE j.user_id = t.user_id AND j.trade_id = t.id)
        ORDER BY t.id DESC;
        """;

    private const string SelectByIdSql = $"""
        SELECT {SelectColumns}
        FROM trades
        WHERE id = @Id AND user_id = @UserId;
        """;

    private const string InsertSql = """
        INSERT INTO trades
            (user_id, account_id, symbol, side, entry_price, exit_price, quantity, pnl, pnl_source, traded_on, holding_minutes, tags, charges, opened_at, closed_at, notes)
        VALUES
            (@UserId, @AccountId, @Symbol, @Side, @EntryPrice, @ExitPrice, @Quantity, @Pnl, @PnlSource, @TradedOn, @HoldingMinutes, @Tags, @Charges, @OpenedAt, @ClosedAt, @Notes)
        RETURNING id;
        """;

    // **`account_id` 必須在 SET 清單裡**：交易可以被編輯到別的帳戶（PUT 的選填 AccountId）。
    // 漏掉這一欄不會有任何錯誤——回應會照樣說「已搬到新帳戶」，資料庫卻原地不動，
    // 正是本專案最忌諱的「以為存了、其實沒存」。編輯交易只有這一條更新路徑。
    // **刻意不碰任何筆記表**（逐筆交易筆記 S2）：trade_journals 以 (user_id, trade_id) 綁定交易，
    // 本語句不改 id／user_id，筆記自動跟著；凍結的 journal_entries 不再隨編輯搬移。
    private const string UpdateSql = """
        UPDATE trades SET
            account_id = @AccountId,
            symbol = @Symbol,
            side = @Side,
            entry_price = @EntryPrice,
            exit_price = @ExitPrice,
            quantity = @Quantity,
            pnl = @Pnl,
            pnl_source = @PnlSource,
            traded_on = @TradedOn,
            holding_minutes = @HoldingMinutes,
            tags = @Tags,
            notes = @Notes,
            charges = @Charges,
            opened_at = @OpenedAt,
            closed_at = @ClosedAt,
            updated_at = now()
        WHERE id = @Id AND user_id = @UserId;
        """;

    private const string DeleteSql = "DELETE FROM trades WHERE id = @Id AND user_id = @UserId;";

    // 刪除保護用：該使用者的該帳戶底下是否還有交易。條件必帶 user_id——
    // 帳戶 id 是全域唯一字串，但少了 user_id 就成了「別人帳戶有交易也擋我」的跨租戶洩漏。
    private const string ExistsForAccountSql = """
        SELECT EXISTS(
            SELECT 1 FROM trades
            WHERE user_id = @userId AND account_id = @accountId);
        """;

    // 平台底下任一帳戶有交易即成立；join 條件帶 user_id，避免跨租戶比對。
    private const string ExistsForPlatformSql = """
        SELECT EXISTS(
            SELECT 1
            FROM trades AS t
            JOIN accounts AS a ON a.user_id = t.user_id AND a.id = t.account_id
            WHERE t.user_id = @userId AND a.platform_id = @platformId);
        """;

    /// <summary>
    /// 建立交易 Repository。
    /// </summary>
    public TradeRepository(IDbConnectionFactory connectionFactory)
    {
        _connectionFactory = connectionFactory;
    }

    /// <summary>
    /// 依使用者與帳戶查詢交易，依交易日期由新到舊排序。
    /// </summary>
    public async Task<IReadOnlyList<TradeDataModel>> GetByAccountsAsync(
        TradeQueryCondition condition,
        CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(
            condition.MissingJournalOn.HasValue ? SelectMissingJournalSql : SelectByAccountsSql,
            new { condition.UserId, AccountIds = condition.AccountIds.ToArray(), condition.MissingJournalOn },
            cancellationToken: cancellationToken);

        var rows = await connection.QueryAsync<TradeDataModel>(command);
        return rows.AsList();
    }

    /// <summary>
    /// 新增一筆交易（含 user_id），回傳新產生的主鍵。
    /// </summary>
    public Task<long> InsertAsync(TradeDataModel trade, CancellationToken cancellationToken = default, Guid? requestId = null)
        => LedgerWrite.ExecuteAsync(_connectionFactory, trade.UserId, requestId, "trade", trade,
            (connection, tx) => connection.ExecuteScalarAsync<long>(new CommandDefinition(
                InsertSql, trade, tx, cancellationToken: cancellationToken)), cancellationToken);

    /// <summary>
    /// 同一個 transaction 寫入匯入交易與該使用者的可用標籤，回傳新增交易筆數。
    /// </summary>
    public async Task<int> InsertManyAsync(IReadOnlyList<TradeDataModel> trades, CancellationToken cancellationToken = default, Guid? requestId = null)
    {
        if (trades.Count == 0)
        {
            return 0;
        }

        var userId = trades[0].UserId;
        if (trades.Any(trade => trade.UserId != userId))
        {
            throw new ArgumentException("同一批匯入必須屬於同一使用者。", nameof(trades));
        }

        var count = await LedgerWrite.ExecuteAsync(_connectionFactory, userId, requestId, "import", trades,
            async (connection, transaction) =>
            {
                // Dapper 對清單參數會於同一連線／交易內逐筆執行同一段 SQL。
                var command = new CommandDefinition(InsertSql, trades, transaction, cancellationToken: cancellationToken);
                var affected = await connection.ExecuteAsync(command);
                var names = TagText.CatalogNames(trades.SelectMany(trade => trade.Tags));
                if (names.Length > 0)
                {
                    // 大批匯入只用一個陣列寫入目錄，任一項失敗都一起回滾。
                    const string tagsSql = """
                        INSERT INTO tags (user_id, name)
                        SELECT @UserId, unnest(@Names::text[])
                        ON CONFLICT (user_id, name) DO NOTHING;
                        """;
                    await connection.ExecuteAsync(new CommandDefinition(
                        tagsSql, new { userId, names }, transaction, cancellationToken: cancellationToken));
                }
                return affected;
            }, cancellationToken);
        return checked((int)count);
    }

    /// <summary>
    /// 更新指定交易（僅限資料所屬使用者），回傳受影響的列數。
    /// </summary>
    public async Task<int> UpdateAsync(TradeDataModel trade, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(UpdateSql, trade, cancellationToken: cancellationToken);
        return await connection.ExecuteAsync(command);
    }

    /// <summary>
    /// 依主鍵取得指定使用者的單筆交易；找不到時回傳 <c>null</c>。
    /// </summary>
    public async Task<TradeDataModel?> GetByIdAsync(long id, long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(SelectByIdSql, new { Id = id, UserId = userId }, cancellationToken: cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<TradeDataModel>(command);
    }

    /// <summary>
    /// 取得該使用者**全部歷史**交易的平均虧損（虧損交易 <c>pnl &lt; 0</c> 的絕對值平均）與虧損筆數。
    /// <para>
    /// <b>刻意不接受任何篩選條件</b>（帳戶、日期都不接）：這個值是 R 的分母，必須是「該使用者全部歷史」。
    /// 能被篩選的參數遲早會被傳入，屆時 R 會隨著畫面上的帳戶或日期選取而改變——同一筆交易顯示不同的 R。
    /// 讓它在**簽章上就無法被篩選**，比在文件裡叮嚀可靠。
    /// </para>
    /// <para>
    /// <b>多租戶（這條特別容易漏）</b>：這是聚合查詢，少了 <c>WHERE user_id</c> 會把**所有人的交易**
    /// 算進來，而且回傳的數字**看起來完全正常**——不會報錯、不會是 0、也不會少一個欄位。
    /// <c>TradeAverageLossTests</c> 以 mutation 驗過此條件拿掉時測試會紅。
    /// </para>
    /// <para>
    /// <c>pnl = 0</c> 既不算虧損也不算獲利，故不列入。無虧損交易時 SQL 的 <c>avg</c> 自然回 <c>NULL</c>，
    /// 對應 <see cref="AverageLossDto.AverageLoss"/> 的 <c>null</c>——不需要也不應該補預設值。
    /// </para>
    /// </summary>
    public async Task<(decimal? AverageLoss, int LosingTradeCount)> GetAverageLossAsync(
        long userId, CancellationToken cancellationToken = default)
    {
        const string sql = """
            SELECT avg(abs(pnl))::numeric(18,2) AS AverageLoss,
                   count(*)                     AS LosingTradeCount
            FROM trades
            WHERE user_id = @UserId AND pnl < 0;
            """;

        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var row = await connection.QuerySingleAsync<AverageLossRow>(
            new CommandDefinition(sql, new { UserId = userId }, cancellationToken: cancellationToken));

        return (row.AverageLoss, row.LosingTradeCount);
    }

    /// <summary>
    /// 判斷指定使用者的指定帳戶底下是否還有交易（刪除保護用）。
    /// </summary>
    public async Task<bool> ExistsForAccountAsync(long userId, string accountId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteScalarAsync<bool>(new CommandDefinition(
            ExistsForAccountSql, new { userId, accountId }, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 判斷指定使用者的指定平台底下（任一帳戶）是否還有交易（刪除保護用）。
    /// </summary>
    public async Task<bool> ExistsForPlatformAsync(long userId, string platformId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        return await connection.ExecuteScalarAsync<bool>(new CommandDefinition(
            ExistsForPlatformSql, new { userId, platformId }, cancellationToken: cancellationToken));
    }

    /// <summary>
    /// 平均虧損查詢的讀取列。
    /// </summary>
    private class AverageLossRow
    {
        public decimal? AverageLoss { get; init; }

        public int LosingTradeCount { get; init; }
    }

    /// <summary>
    /// 刪除指定使用者的指定交易，回傳受影響的列數。
    /// </summary>
    public async Task<int> DeleteAsync(long id, long userId, CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var command = new CommandDefinition(DeleteSql, new { Id = id, UserId = userId }, cancellationToken: cancellationToken);
        return await connection.ExecuteAsync(command);
    }

    /// <summary>
    /// 刪除交易，並在同一 transaction 內、DELETE 之前：查得「這筆交易有沒有交易筆記」（<c>trade_journals</c>），
    /// 並清除它承接的那一列凍結舊日記（<c>journal_entries</c>）。該筆的 <c>trade_journals</c> 由複合外鍵
    /// <c>ON DELETE CASCADE</c> 帶走。
    /// <para>
    /// <b>三段語句、同一 transaction</b>：
    /// (1) <c>SELECT … FROM trades WHERE id=@Id AND user_id=@UserId FOR UPDATE</c>——歸屬檢查兼鎖住交易列。
    /// 找不到（不存在或別人的）就 Rollback、什麼都不動。鎖的用途：新增交易筆記的 INSERT 要檢查外鍵、
    /// 會對 trades 這一列取 <c>FOR KEY SHARE</c>，與 <c>FOR UPDATE</c> 互斥；所以 (2) 查到的「有沒有筆記」
    /// 在 (3) 刪除前不會被並行寫入的新筆記推翻（否則 cascade 會刪掉一篇回應說「沒有」的筆記）。
    /// (2) 單一 CTE：讀這筆交易的 <c>trade_journals</c> 列（<c>HadTradeJournal</c>），並依其
    /// <c>source_journal_entry_id</c> 刪掉凍結副本——必須在 DELETE 之前，因為 cascade 一走，
    /// 就再也查不出它有沒有筆記、承接自哪一列。
    /// (3) <c>DELETE FROM trades WHERE id=@Id AND user_id=@UserId</c>。
    /// </para>
    /// <para>
    /// <b><c>journalDeleted</c> 取 <c>HadTradeJournal</c>，不取凍結副本清除列數</b>：0029 之後新寫的筆記
    /// <c>source_journal_entry_id</c> 為 NULL，凍結表本無其副本；用清除列數會把「有筆記」誤報成「沒有」。
    /// 舊的「同鍵已無其他交易才刪」鍵比對機制已於 S1 移除（它在「刪掉承接筆記的 MIN(id) 那筆但同鍵尚有
    /// 其他交易」與「交易改過帳戶／商品／日期後再刪」兩種情況會漏刪）。
    /// </para>
    /// <para>
    /// <b>多租戶</b>：三段都帶 <c>user_id = @UserId</c>；CTE 內的讀取與凍結副本 DELETE 也各自帶（互為雙重條件）。
    /// 刪除歸屬由 (1)／(3) 的 <c>id = @Id AND user_id = @UserId</c> 守住，刪不到就 Rollback。
    /// </para>
    /// <para>
    /// <b>刻意不碰 <c>daily_summaries</c>（每日總結），這不是漏掉</b>：它的鍵只有
    /// <c>(user_id, entry_date)</c>，記的是**那一天本身**，與任何**個別**交易都沒有一對一關係——
    /// 即使把某天的交易全部刪光，使用者對那一天的回顧仍然成立。
    /// <c>TradeDeleteJournalLinkageTests.NeverTouchesDailySummary</c> 會在有人替刪除路徑
    /// 加上 <c>daily_summaries</c> 的刪除時變紅。
    /// </para>
    /// </summary>
    /// <returns>受影響的交易列數、刪除前是否有交易筆記、以及被清除的凍結舊日記列數。</returns>
    public async Task<(int TradesDeleted, bool HadTradeJournal, int FrozenCopiesDeleted)> DeleteWithJournalAsync(
        long id, long userId, CancellationToken cancellationToken = default)
    {
        const string lockOwnedTradeSql = """
            SELECT id FROM trades
            WHERE id = @Id AND user_id = @UserId
            FOR UPDATE;
            """;

        const string inspectJournalAndDeleteFrozenCopySql = """
            WITH note AS (
                SELECT tj.source_journal_entry_id
                FROM trade_journals tj
                WHERE tj.trade_id = @Id AND tj.user_id = @UserId
            ),
            frozen AS (
                DELETE FROM journal_entries j
                WHERE j.user_id = @UserId
                  AND j.id IN (SELECT note.source_journal_entry_id FROM note)
                RETURNING j.id
            )
            SELECT EXISTS (SELECT 1 FROM note) AS HadTradeJournal,
                   (SELECT count(*)::int FROM frozen) AS FrozenCopiesDeleted;
            """;

        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var parameters = new { Id = id, UserId = userId };

        var locked = await connection.QuerySingleOrDefaultAsync<long?>(new CommandDefinition(
            lockOwnedTradeSql, parameters, transaction, cancellationToken: cancellationToken));
        if (locked is null)
        {
            // 找不到（或不屬於此使用者）：一列都不動，也不透露該 id 有沒有筆記。
            await transaction.RollbackAsync(cancellationToken);
            return (0, false, 0);
        }

        var inspection = await connection.QuerySingleAsync<JournalInspectionRow>(new CommandDefinition(
            inspectJournalAndDeleteFrozenCopySql, parameters, transaction, cancellationToken: cancellationToken));

        var tradesDeleted = await connection.ExecuteAsync(new CommandDefinition(
            DeleteSql, parameters, transaction, cancellationToken: cancellationToken));

        if (tradesDeleted == 0)
        {
            // 已鎖住仍刪不到理論上不會發生；仍交給 transaction 保證「一列都沒動」，而不是假設它不發生。
            await transaction.RollbackAsync(cancellationToken);
            return (0, false, 0);
        }

        await transaction.CommitAsync(cancellationToken);
        return (tradesDeleted, inspection.HadTradeJournal, inspection.FrozenCopiesDeleted);
    }

    /// <summary>
    /// 刪交易前的筆記檢查結果列。
    /// </summary>
    private class JournalInspectionRow
    {
        public bool HadTradeJournal { get; init; }

        public int FrozenCopiesDeleted { get; init; }
    }
}
