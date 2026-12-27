using System.Data;
using Dapper;
using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 在作品集的空白資料庫建立一個唯讀身分與十二週的虛構交易。
/// 所有日期都以同一筆 PostgreSQL 交易開始時的日期為準。
/// </summary>
[Migration(35, "建立 Keel 唯讀作品集與模擬交易紀錄")]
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

            connection.Execute(CreateAccounts, new { userId }, transaction);
            var today = DateOnly.FromDateTime(connection.QuerySingle<DateTime>(
                "SELECT current_date::timestamp;", transaction: transaction));
            var days = SessionOffsets(today).Take(60).ToArray();
            SeedTrades(connection, transaction, userId, days);
            connection.Execute(InsertSummary, Summaries.Select((item, i) =>
                new { userId, DaysAgo = days[i], item.Mood, item.Notes }), transaction);
        });
    }

    /// <summary>
    /// 不執行刪除。重新展示請使用新的空白資料庫。
    /// </summary>
    public override void Down() =>
        throw new NotSupportedException("作品集資料不提供自動刪除或覆寫。");

    private const string CreateAccounts = """
        INSERT INTO platforms (user_id, id, name) VALUES
            (@userId, 'demo-harbor', 'Harbor Lab'),
            (@userId, 'demo-tide', 'Tide Lab');
        INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on) VALUES
            (@userId, 'demo-atlas', 'demo-harbor', 'Atlas 50K', 50000, 'Funded', 'Active', current_date - 104),
            (@userId, 'demo-orbit', 'demo-tide', 'Orbit 100K', 100000, 'Evaluation', 'Active', current_date - 91);
        INSERT INTO app_settings (user_id) VALUES (@userId);
        INSERT INTO tags (user_id, name)
            SELECT @userId, unnest(ARRAY['breakout','retest','trend','reversal','range','false-breakout','news','manual']);
        INSERT INTO account_transactions (user_id, account_id, type, amount, occurred_on, note) VALUES
            (@userId, 'demo-atlas', 'eval_fee',         -89, current_date - 104, '模擬評估'),
            (@userId, 'demo-atlas', 'activation_fee',  -129, current_date - 95,  '啟用練習帳戶'),
            (@userId, 'demo-orbit', 'eval_fee',        -149, current_date - 91,  '第二組練習'),
            (@userId, 'demo-atlas', 'payout',           350, current_date - 35,  '第一期模擬出金'),
            (@userId, 'demo-orbit', 'subscription_fee', -49, current_date - 31,  '續期'),
            (@userId, 'demo-atlas', 'payout',           520, current_date - 6,   '第二期模擬出金');
        """;

    /// <summary>
    /// 每個工作日一組交易。若月初尚未有工作日，用一組週末回放練習展示新月份。
    /// </summary>
    private static IEnumerable<int> SessionOffsets(DateOnly today)
    {
        for (var offset = 0; ; offset++)
        {
            var day = today.AddDays(-offset);
            if (day.DayOfWeek is not (DayOfWeek.Saturday or DayOfWeek.Sunday)
                || (offset == 0 && today.Day <= 2))
            {
                yield return offset;
            }
        }
    }

    private record Setup(string Strategy, string Caption, string Mood, string Journal, string Mistake = "");

    private static readonly Setup[] Setups =
    [
        new("retest", "回測守住開盤區間", "Patient", "第一段突破先讓它走。回測時成交量縮小，等下一根收回區間外才進場。"),
        new("breakout", "突破後量能未跟上", "FOMO", "價格剛越過區間就追進去。回頭看，收盤仍在區間內。下次先等收線。", "追價進場"),
        new("trend", "沿短均線移動保護點", "Calm", "第二段推進後才調整保護點，留給正常回檔足夠空間。"),
        new("range", "區間邊界失守", "Calm", "原先預期價格回到中線。邊界被穿越後依計畫退出，沒有加碼攤平。"),
        new("reversal", "第二次測試前高低點", "Confident", "第二次測試沒有延續，等價格回到前一根的區間才確認反轉。"),
        new("false-breakout", "假突破回到箱體", "Patient", "先看到突破失敗，再等價格收回箱體。到中線就結束這次練習。"),
        new("trend", "逆著大週期搶回檔", "Fearful", "只看小週期的反向訊號，忽略大週期仍有趨勢。下次先標出大週期方向。", "忽略趨勢"),
        new("breakout", "壓縮後的第一段延伸", "Confident", "盤整時先畫好上下緣，等波幅與成交量一起擴大才執行。"),
        new("range", "回到區間中線", "Patient", "只在邊界等訊號，第一個目標放在中線，剩下的空間留給下一筆。"),
        new("reversal", "提早猜測轉折", "Greedy", "只出現一根長影線就猜轉折，還沒等到結構改變。先記錄，再觀察下一次測試。", "未等確認"),
        new("retest", "回測無法站回關鍵價", "Calm", "關鍵價被重新穿越，原先的假設失效。依照預定風險離場。"),
        new("trend", "順勢等第二段推進", "Patient", "第一段走勢太快，回檔時才找到明確的失效點。這次沒有提早追單。")
    ];

    /// <summary>
    /// 固定亂數種子只用於價格、時間與部位變化。使用相對跳動數，從 instruments 取合約規格及費用。
    /// </summary>
    private static void SeedTrades(IDbConnection connection, IDbTransaction transaction, long userId, int[] days)
    {
        var random = new Random(35);
        (string Symbol, decimal Basis)[] contracts =
            [("MNQ", 20400m), ("MES", 5840m), ("MGC", 2720m), ("MCL", 72m)];
        for (var session = days.Length - 1; session >= 0; session--)
        {
            var slots = session % 3 == 1 ? 2 : 3;
            for (var slot = 0; slot < slots; slot++)
            {
                var index = (session * 5 + slot) % Setups.Length;
                var setup = Setups[index];
                var (symbol, basis) = contracts[(session + slot * 3) % contracts.Length];
                var gain = index is 1 or 3 or 6 or 9 or 10 ? -random.Next(8, 35) : random.Next(10, 54);
                var orbit = slot == 1;
                connection.Execute(InsertTrade, new
                {
                    userId, AccountId = orbit ? "demo-orbit" : "demo-atlas", DaysAgo = days[session],
                    symbol, basis, EntryTicks = random.Next(-100, 101), GainTicks = gain,
                    Direction = random.Next(2) == 0 ? 1 : -1, Quantity = random.Next(1, 5),
                    OpenMinutes = 480 + slot * 165 + random.Next(0, 45), Duration = random.Next(4, 90),
                    setup.Strategy, setup.Caption, setup.Mood, setup.Mistake,
                    Journal = session < 4 || (slot == 0 && session % 5 == 0) ? setup.Journal : ""
                }, transaction);
            }
        }
    }

    private const string InsertTrade = """
        WITH prices AS (
            SELECT symbol, @basis + @EntryTicks * tick_size AS entry,
                   @GainTicks * tick_size AS movement, point_value, round_trip_fee,
                   (current_date - @DaysAgo + @OpenMinutes * interval '1 minute') AT TIME ZONE 'UTC' AS opened
            FROM instruments WHERE symbol = @symbol
        ), created AS (
            INSERT INTO trades (user_id, account_id, traded_on, symbol, side, quantity, entry_price, exit_price,
                                opened_at, closed_at, holding_minutes, tags, charges, pnl, pnl_source, notes)
            SELECT @userId, @AccountId, current_date - @DaysAgo, symbol,
                   CASE WHEN @Direction = 1 THEN 'Long' ELSE 'Short' END, @Quantity,
                   entry, entry + @Direction * movement, opened, opened + @Duration * interval '1 minute',
                   @Duration, ARRAY[@Strategy]::text[], round_trip_fee * @Quantity,
                   round((movement * point_value - round_trip_fee) * @Quantity, 2), 'calculated', @Caption
            FROM prices RETURNING user_id, id
        )
        INSERT INTO trade_journals (user_id, trade_id, notes, emotions, mistakes)
        SELECT user_id, id, '<p>' || @Journal || '</p>', ARRAY[@Mood]::text[],
               CASE WHEN @Mistake = '' THEN '[]'::jsonb
                    ELSE jsonb_build_array(jsonb_build_object('label', @Mistake, 'checked', true)) END
        FROM created WHERE @Journal <> '';
        """;

    private static readonly (string Mood, string Notes)[] Summaries =
    [
        ("Patient", "今天只練習等待回測。進場前先寫下失效條件，收盤後再對照實際執行。"),
        ("Calm", "把兩個時間尺度分開看。大週期定方向，小週期決定是否有合理的進場點。"),
        ("Fearful", "第一筆出場後猶豫了一陣子。下一次先休息五分鐘，再重新讀圖。"),
        ("Confident", "盤前標記的區間很有用。下次也把沒有進場的機會記下來，檢查篩選條件。"),
        ("FOMO", "走勢突然加速時最容易追價。明天先設定提醒，等收線再做決定。"),
        ("Patient", "今天練習分辨突破和假突破。下次回放時，先遮住右側走勢再寫判斷。"),
        ("Calm", "把每次離場原因分成規則觸發和臨時決定。後者留到週末逐筆檢查。"),
        ("Patient", "早盤波動很小。等待有明確邊界的型態，比一直調整進場價更容易執行。"),
        ("Calm", "記下每次進場前的停頓。下一組練習要比較等待一根收線後的結果。"),
        ("Confident", "盤後先重看最不確定的一筆，再對照原先的交易計畫。")
    ];

    private const string InsertSummary = """
        INSERT INTO daily_summaries (user_id, entry_date, mood, notes)
        VALUES (@userId, current_date - @DaysAgo, @Mood, '<p>' || @Notes || '</p>');
        """;
}
