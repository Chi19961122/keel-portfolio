using System.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.Journal;

/// <summary>
/// 舊「商品×日」日記（<c>journal_entries</c>）回填到「逐筆交易筆記」（<c>trade_journals</c>）的共用 SQL，
/// 以及回填後的對帳查詢。Migration 0029 與整合測試共用同一份，避免「測的不是真的那一份」。
/// <para>
/// <b>作用範圍參數化</b>：所有語句都以 <c>@UserIds bigint[]</c> 限定使用者，<c>NULL</c>＝全部。
/// Migration 傳 <c>NULL</c>；整合測試只傳自己植入的使用者 id——如此在已套用 0029、
/// 且含真實日記的共用資料庫上，測試不會撞 PK <c>trade_id</c> 或重複寫入 legacy。
/// </para>
/// </summary>
public static class TradeJournalBackfill
{
    /// <summary>
    /// 「這篇舊日記對得到這筆交易」的判準：同使用者、同帳戶、同商品、同日。
    /// <para>
    /// <b><c>t.user_id = j.user_id</c> 不可省</b>：<c>journal_entries</c> 對 <c>accounts</c> 沒有外鍵，
    /// 「B 的日記掛 A 的 account_id」是插得進去的真實資料形狀；少了這一條，B 的日記會對到 A 的交易。
    /// 掛上與孤兒補集**共用這一個判準**，所以兩者必然互補、不重不漏。
    /// </para>
    /// </summary>
    private const string MatchPredicate = """
        t.user_id = j.user_id
              AND t.account_id = j.account_id
              AND t.symbol = j.symbol
              AND t.traded_on = j.entry_date
        """;

    /// <summary>
    /// 舊日記的作用範圍（<c>@UserIds</c> 為 <c>NULL</c> 時為全部使用者）。
    /// </summary>
    private const string JournalScope = "(CAST(@UserIds AS bigint[]) IS NULL OR j.user_id = ANY(CAST(@UserIds AS bigint[])))";

    /// <summary>
    /// <c>trade_journals</c> 的作用範圍（對帳用）。
    /// </summary>
    private const string TradeJournalScope = "(CAST(@UserIds AS bigint[]) IS NULL OR tj.user_id = ANY(CAST(@UserIds AS bigint[])))";

    /// <summary>
    /// <c>journal_entries_legacy</c> 的作用範圍（對帳用）。
    /// </summary>
    private const string LegacyScope = "(CAST(@UserIds AS bigint[]) IS NULL OR l.user_id = ANY(CAST(@UserIds AS bigint[])))";

    /// <summary>
    /// 回填 SQL：對得到交易的舊日記掛到該組 <c>MIN(t.id)</c> 那筆交易；對不到的（孤兒）進 legacy。
    /// 兩者都寫入 <c>source_journal_entry_id = j.id</c>，供刪交易時精準清除凍結副本。
    /// <para>
    /// <b>INSERT 的 <c>user_id</c> 用 <c>j.user_id</c></b>（不是 <c>t.user_id</c>）：判準已要求兩者相等，
    /// 這是縱深防禦——即使判準被改壞而對到別人的交易，錯綁也會撞複合外鍵
    /// <c>(user_id, trade_id) → trades (user_id, id)</c> 變成例外，而不是無聲掛錯。
    /// </para>
    /// <para>參數：<c>@UserIds bigint[]</c>（<c>NULL</c>＝全部使用者）。</para>
    /// </summary>
    public const string Sql = $"""
        INSERT INTO trade_journals (trade_id, user_id, notes, emotions, mistakes, updated_at, source_journal_entry_id)
        SELECT m.trade_id, j.user_id, j.notes, j.emotions, j.mistakes, j.updated_at, j.id
        FROM journal_entries j
        CROSS JOIN LATERAL (
            SELECT MIN(t.id) AS trade_id
            FROM trades t
            WHERE {MatchPredicate}
        ) m
        WHERE m.trade_id IS NOT NULL
          AND {JournalScope};

        INSERT INTO journal_entries_legacy
            (user_id, account_id, symbol, entry_date, notes, emotions, mistakes, updated_at, source_journal_entry_id)
        SELECT j.user_id, j.account_id, j.symbol, j.entry_date, j.notes, j.emotions, j.mistakes, j.updated_at, j.id
        FROM journal_entries j
        WHERE NOT EXISTS (
                SELECT 1 FROM trades t
                WHERE {MatchPredicate}
            )
          AND {JournalScope};
        """;

    /// <summary>
    /// 按使用者對帳：每位使用者「對得到交易的舊日記數 = 承接列數」「孤兒數 = legacy 列數」，只回不符的使用者。
    /// <para>
    /// <b>刻意不重用 <see cref="MatchPredicate"/></b>：對帳要能抓到回填判準本身被改壞，
    /// 共用同一個常數就等於拿回填去驗回填。這裡逐字重寫一次判準。
    /// </para>
    /// </summary>
    private const string PerUserMismatchSql = $"""
        WITH expected AS (
            SELECT j.user_id,
                   count(*) FILTER (WHERE EXISTS (
                       SELECT 1 FROM trades t
                       WHERE t.user_id = j.user_id AND t.account_id = j.account_id
                         AND t.symbol = j.symbol AND t.traded_on = j.entry_date)) AS attached,
                   count(*) FILTER (WHERE NOT EXISTS (
                       SELECT 1 FROM trades t
                       WHERE t.user_id = j.user_id AND t.account_id = j.account_id
                         AND t.symbol = j.symbol AND t.traded_on = j.entry_date)) AS orphans
            FROM journal_entries j
            WHERE {JournalScope}
            GROUP BY j.user_id
        ),
        attached AS (
            SELECT tj.user_id, count(*) AS n
            FROM trade_journals tj
            WHERE tj.source_journal_entry_id IS NOT NULL AND {TradeJournalScope}
            GROUP BY tj.user_id
        ),
        legacy AS (
            SELECT l.user_id, count(*) AS n
            FROM journal_entries_legacy l
            WHERE {LegacyScope}
            GROUP BY l.user_id
        ),
        merged AS (
            SELECT coalesce(e.user_id, a.user_id) AS user_id,
                   coalesce(e.attached, 0) AS expected_attached,
                   coalesce(a.n, 0)        AS actual_attached,
                   coalesce(e.orphans, 0)  AS expected_orphans
            FROM expected e
            FULL JOIN attached a ON a.user_id = e.user_id
        )
        SELECT coalesce(m.user_id, l.user_id)   AS UserId,
               coalesce(m.expected_attached, 0) AS ExpectedAttached,
               coalesce(m.actual_attached, 0)   AS ActualAttached,
               coalesce(m.expected_orphans, 0)  AS ExpectedOrphans,
               coalesce(l.n, 0)                 AS ActualOrphans
        FROM merged m
        FULL JOIN legacy l ON l.user_id = m.user_id
        WHERE coalesce(m.expected_attached, 0) <> coalesce(m.actual_attached, 0)
           OR coalesce(m.expected_orphans, 0) <> coalesce(l.n, 0)
        ORDER BY 1;
        """;

    /// <summary>
    /// 承接列的 <c>user_id</c> 與其交易擁有者不一致的列數（必須為 0）。
    /// </summary>
    private const string UserIdMismatchSql = $"""
        SELECT count(*)
        FROM trade_journals tj
        JOIN trades t ON t.id = tj.trade_id
        WHERE tj.user_id <> t.user_id
          AND {TradeJournalScope};
        """;

    /// <summary>
    /// 承接列／legacy 列與來源舊日記內容不一致的列數（必須為 0）：notes／emotions／mistakes 逐字比對，
    /// legacy 另比對 user_id／account_id／symbol／entry_date。全量比對，不是抽樣。
    /// </summary>
    private const string ContentMismatchSql = $"""
        SELECT
            (SELECT count(*)
             FROM trade_journals tj
             JOIN journal_entries j ON j.id = tj.source_journal_entry_id
             WHERE {TradeJournalScope}
               AND (tj.user_id <> j.user_id
                    OR tj.notes IS DISTINCT FROM j.notes
                    OR tj.emotions IS DISTINCT FROM j.emotions
                    OR tj.mistakes IS DISTINCT FROM j.mistakes))
          +
            (SELECT count(*)
             FROM journal_entries_legacy l
             JOIN journal_entries j ON j.id = l.source_journal_entry_id
             WHERE {LegacyScope}
               AND (l.user_id <> j.user_id
                    OR l.account_id <> j.account_id
                    OR l.symbol <> j.symbol
                    OR l.entry_date <> j.entry_date
                    OR l.notes IS DISTINCT FROM j.notes
                    OR l.emotions IS DISTINCT FROM j.emotions
                    OR l.mistakes IS DISTINCT FROM j.mistakes));
        """;

    /// <summary>
    /// 在指定連線／transaction 內執行回填，回傳兩段 INSERT 的影響列數總和（承接＋legacy）。
    /// </summary>
    /// <param name="connection">已開啟的連線。</param>
    /// <param name="transaction">所屬 transaction（migration 或測試的 transaction）。</param>
    /// <param name="userIds">作用範圍的使用者 id；<c>null</c>＝全部使用者。</param>
    public static int Run(IDbConnection connection, IDbTransaction? transaction, long[]? userIds)
    {
        return connection.Execute(Sql, new { UserIds = userIds }, transaction);
    }

    /// <summary>
    /// 在指定連線／transaction 內對帳，回傳所有不符項目（空結果＝對帳通過）。
    /// </summary>
    /// <param name="connection">已開啟的連線。</param>
    /// <param name="transaction">所屬 transaction。</param>
    /// <param name="userIds">作用範圍的使用者 id；<c>null</c>＝全部使用者。</param>
    public static TradeJournalReconciliation Reconcile(IDbConnection connection, IDbTransaction? transaction, long[]? userIds)
    {
        var parameters = new { UserIds = userIds };
        var perUser = connection.Query<TradeJournalReconciliationRow>(PerUserMismatchSql, parameters, transaction).AsList();
        var userIdMismatch = connection.ExecuteScalar<long>(UserIdMismatchSql, parameters, transaction);
        var contentMismatch = connection.ExecuteScalar<long>(ContentMismatchSql, parameters, transaction);

        return new TradeJournalReconciliation
        {
            PerUserMismatches = perUser,
            UserIdMismatchCount = userIdMismatch,
            ContentMismatchCount = contentMismatch,
        };
    }
}

/// <summary>
/// 回填對帳結果。<see cref="IsClean"/> 為 <c>false</c> 時 migration 必須拋例外 rollback。
/// </summary>
public class TradeJournalReconciliation
{
    /// <summary>
    /// 按使用者計數不符的列（空＝全部相符）。
    /// </summary>
    public IReadOnlyList<TradeJournalReconciliationRow> PerUserMismatches { get; init; } = [];

    /// <summary>
    /// 承接列 <c>user_id</c> 與交易擁有者不一致的列數。
    /// </summary>
    public long UserIdMismatchCount { get; init; }

    /// <summary>
    /// 承接列／legacy 列與來源內容不一致的列數。
    /// </summary>
    public long ContentMismatchCount { get; init; }

    /// <summary>
    /// 是否完全對帳通過。
    /// </summary>
    public bool IsClean => PerUserMismatches.Count == 0 && UserIdMismatchCount == 0 && ContentMismatchCount == 0;
}

/// <summary>
/// 單一使用者的對帳不符列。
/// </summary>
public class TradeJournalReconciliationRow
{
    /// <summary>
    /// 使用者 id。
    /// </summary>
    public long UserId { get; init; }

    /// <summary>
    /// 應承接（對得到交易）的舊日記數。
    /// </summary>
    public long ExpectedAttached { get; init; }

    /// <summary>
    /// 實際承接列數（<c>trade_journals</c> 中有 <c>source_journal_entry_id</c> 的列）。
    /// </summary>
    public long ActualAttached { get; init; }

    /// <summary>
    /// 應進 legacy 的孤兒數。
    /// </summary>
    public long ExpectedOrphans { get; init; }

    /// <summary>
    /// 實際 legacy 列數。
    /// </summary>
    public long ActualOrphans { get; init; }
}
