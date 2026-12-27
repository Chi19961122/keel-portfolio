using System.Data;
using Chi.TradeLog.Repositories.Instruments;
using Dapper;
using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 在作品集的空白資料庫建立一個唯讀身分與六十週的台股 ETF 模擬投入。
/// 以同一筆 PostgreSQL 交易開始時的台灣日期為準。
/// </summary>
[Migration(35, "建立 Keel 唯讀作品集與台股 ETF 模擬紀錄")]
public class Migration0035_PortfolioSeed : Migration
{
    /// <summary>
    /// 先確認資料表來源與空白狀態。所有租戶資料都有使用者外鍵，故不接手任何既有使用者。
    /// </summary>
    public override void Up()
    {
        Execute.WithConnection((connection, transaction) =>
        {
            connection.Execute("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE;", transaction: transaction);
            var emptyPortfolio = connection.ExecuteScalar<bool>("""
                SELECT obj_description('users'::regclass, 'pg_class') IS NOT DISTINCT FROM 'keel-portfolio-v1'
                    AND NOT EXISTS (SELECT FROM users)
                    AND NOT EXISTS (SELECT FROM accounts)
                    AND NOT EXISTS (SELECT FROM trades);
                """, transaction: transaction);
            if (emptyPortfolio is false)
            {
                throw new InvalidOperationException("Keel 作品集只能在專用的空白資料庫初始化。");
            }

            var userId = connection.QuerySingle<long>("""
                INSERT INTO users (email, display_name, password_hash, is_demo, is_admin)
                VALUES ('demo@keel.example', 'Keel Demo', @Hash, true, false)
                RETURNING id;
                """, new { Hash = BCrypt.Net.BCrypt.HashPassword("KeelDemo2026!") }, transaction);

            var today = connection.QuerySingle<DateTime>(
                "SELECT (current_timestamp AT TIME ZONE 'Asia/Taipei')::date::timestamp;", transaction: transaction);
            var latest = today.AddDays(today.DayOfWeek switch
            {
                DayOfWeek.Saturday => -1,
                DayOfWeek.Sunday => -2,
                _ => 0
            });

            connection.Execute("""
                INSERT INTO instruments (symbol, name, point_value, tick_size, round_trip_fee)
                VALUES (@Symbol, @Name, 1, 0.01, 0);
                """, PortfolioFunds.All, transaction);
            connection.Execute(CreateAccounts, new { userId, OpenedOn = latest.AddDays(-7 * 59) }, transaction);
            SeedTrades(connection, transaction, userId, latest);
            connection.Execute(InsertSummary, Summaries.Select((item, i) =>
                new { userId, EntryDate = latest.AddDays(-7 * i), item.Mood, item.Notes }), transaction);
        });
    }

    /// <summary>
    /// 不執行刪除。重新展示請使用新的空白資料庫。
    /// </summary>
    public override void Down() =>
        throw new NotSupportedException("作品集資料不提供自動刪除或覆寫。");

    private const string CreateAccounts = """
        INSERT INTO platforms (user_id, id, name) VALUES
            (@userId, 'demo-harbor', 'Long-term'),
            (@userId, 'demo-tide', 'Income');
        INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on) VALUES
            (@userId, 'demo-atlas', 'demo-harbor', 'Market Core', NULL, 'Funded', 'Active', @OpenedOn),
            (@userId, 'demo-orbit', 'demo-tide', 'Dividend Plan', NULL, 'Funded', 'Active', @OpenedOn);
        INSERT INTO app_settings (user_id) VALUES (@userId);
        INSERT INTO tags (user_id, name)
            SELECT @userId, unnest(ARRAY['dca','rebalance','reinvest','top-up']);
        """;

    private record Plan(string Tag, string Caption, string Mood, string Journal, string Mistake = "");

    private static readonly Plan[] CorePlans =
    [
        new("dca", "本週定期定額", "Patient", "先扣掉手續費再算可買股數。沒用完的零頭留在下週的投入預算。"),
        new("dca", "持續累積核心部位", "Calm", "這週先用累積股數檢視進度，避免只看最近一筆的漲跌。"),
        new("dca", "依預算買進零股", "Patient", "上次試算漏了手續費，這週重新核對股數和實付金額。", "漏計手續費"),
        new("dca", "依計畫累積股數", "Confident", "先保留日常支出，再從每週預算扣款。今天沒有增加臨時投入。"),
        new("dca", "定期投入市值核心", "Calm", "檢視兩個組合的累計投入，這週仍依原本的定期定額計畫執行。"),
        new("dca", "固定週期買進", "Patient", "這次能買的股數和前一次不同，兩筆都在預算內，持續按週記錄。")
    ];

    private static readonly Plan[] IncomePlans =
    [
        new("reinvest", "配息再投入", "Calm", "將累積的配息併入本週預算。分開記錄資金來源，避免把配息當作新增儲蓄。"),
        new("dca", "股息組合定期定額", "Patient", "維持固定投入日，月底再一起核對股息組合的占比。"),
        new("rebalance", "檢視收益配置", "Confident", "用本週新增資金補足占比較低的部位，持續持有原有股數。"),
        new("dca", "按週累積股息部位", "Calm", "這次只使用例行預算。等累積的配息足夠買進零股，再一起投入。")
    ];

    private static readonly Plan[] ExtraPlans =
    [
        new("rebalance", "補足核心配置", "Confident", "先檢視配置，再用額外預算補足比重較低的標的，原有部位繼續持有。"),
        new("top-up", "結餘加碼", "Patient", "把前幾週零股預算的結餘集中使用，保留原有的定期定額計畫。"),
        new("top-up", "額外投入零股", "Calm", "上次先決定股數才算可用金額，這次先確認剩餘預算。", "未先核對預算")
    ];

    /// <summary>
    /// 兩組每週各投入一次，市值核心每三週另投入兩次。所有價格均為固定公式產生的示意值。
    /// </summary>
    private static void SeedTrades(IDbConnection connection, IDbTransaction transaction, long userId, DateTime latest)
    {
        int[] coreRotation = [0, 1, 0, 2, 0];
        for (var week = 59; week >= 0; week--)
        {
            var core = coreRotation[week % coreRotation.Length];
            var income = week % PortfolioFunds.Income.Length;
            AddLot("demo-atlas", PortfolioFunds.Core[core], CorePlans[week % CorePlans.Length], 2000, 0);
            AddLot("demo-orbit", PortfolioFunds.Income[income], IncomePlans[week % IncomePlans.Length], 1200, 1);
            if (week % 3 != 1)
            {
                var extra = (core + 1 + week / 3 % 2) % PortfolioFunds.Core.Length;
                AddLot("demo-atlas", PortfolioFunds.Core[extra], ExtraPlans[(week + week / 3) % ExtraPlans.Length], 800, 2);
            }

            void AddLot(string accountId, PortfolioFunds.Fund fund, Plan plan, int budget, int slot)
            {
                // 共同的週期波動加上各標的不同起伏。每筆手續費 1 元，零股一律取整。
                var phase = Array.IndexOf(PortfolioFunds.All, fund) * 1.5;
                var wave = 0.04 * Math.Sin(week * 0.4 - 0.5) + 0.035 * Math.Cos(week * 0.21 + phase);
                var entry = Math.Round(fund.ReferencePrice * (1m - week * 0.003m + (decimal)wave), 2);
                var quantity = (int)((budget - 1) / entry);
                var withNote = week < 4 || (slot == 0 && week % 5 == 0);
                connection.Execute(InsertTrade, new
                {
                    userId, accountId, TradeDate = latest.AddDays(-7 * week), Minutes = slot * 7,
                    fund.Symbol, entry, quantity, fund.ReferencePrice,
                    plan.Tag, plan.Caption, plan.Mood, plan.Mistake,
                    Journal = withNote ? $"{fund.Symbol} 買進 {quantity} 股。{plan.Journal}" : ""
                }, transaction);
            }
        }
    }

    // exit_price 僅存放同一標的一致的模擬參考價；無賣出紀錄，損益皆為未實現估值。
    private const string InsertTrade = """
        WITH created AS (
            INSERT INTO trades (user_id, account_id, traded_on, symbol, side, quantity, entry_price, exit_price,
                                opened_at, closed_at, holding_minutes, tags, charges, pnl, pnl_source, notes)
            VALUES (@userId, @accountId, @TradeDate, @Symbol, 'Long', @quantity, @entry, @ReferencePrice,
                    (@TradeDate::date + time '10:00' + @Minutes * interval '1 minute') AT TIME ZONE 'Asia/Taipei',
                    NULL, NULL, ARRAY[@Tag]::text[], 1, round((@ReferencePrice - @entry) * @quantity - 1, 2),
                    'calculated', @Caption)
            RETURNING user_id, id
        )
        INSERT INTO trade_journals (user_id, trade_id, notes, emotions, mistakes)
        SELECT user_id, id, '<p>' || @Journal || '</p>', ARRAY[@Mood]::text[],
               CASE WHEN @Mistake = '' THEN '[]'::jsonb
                    ELSE jsonb_build_array(jsonb_build_object('label', @Mistake, 'checked', true)) END
        FROM created WHERE @Journal <> '';
        """;

    private static readonly (string Mood, string Notes)[] Summaries =
    [
        ("Patient", "本週完成定期定額，也把累積的配息再投入。接下來先看兩個組合的占比，再安排下次加碼。"),
        ("Calm", "核對定期定額的扣款和新增股數。保留每筆手續費，月底就能從紀錄算出實際成本。"),
        ("Confident", "今天檢視配置，把額外預算用在原本占比較低的部位。下次先確認預算再算股數。"),
        ("Patient", "把兩個組合的投入分開整理，日常支出照舊，剩下的錢才用來加碼。"),
        ("Calm", "配息再投入時，也記下每筆買進的成本。下次整理時會把配息和每週新增的資金分開看。"),
        ("Patient", "定期定額持續執行。這週先核對累積股數，再比較投入總額和模擬參考市值。"),
        ("Confident", "檢視市值核心和股息組合的比重，將這週的新增資金分配到兩邊，原有股數都保留。"),
        ("Calm", "把零股買進後的結餘記下來。下次有額外預算，再和這筆結餘一起規劃。"),
        ("Patient", "回顧近一年的定期定額紀錄，確認每週都留下成本、股數和手續費，方便下一次檢視配置。"),
        ("Calm", "整理兩個組合的買進紀錄。每檔都用同一個模擬參考價估值，方便比較各批次的成本。")
    ];

    private const string InsertSummary = """
        INSERT INTO daily_summaries (user_id, entry_date, mood, notes)
        VALUES (@userId, @EntryDate, @Mood, '<p>' || @Notes || '</p>');
        """;
}
