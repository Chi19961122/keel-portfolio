using Xunit;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 標記「需要真實 PostgreSQL」的測試：未設定 <see cref="ConnectionStringVariable"/> 時，
/// 由 xUnit 正式**略過**（Skip），而不是在測試內 <c>return</c> 當作通過。
/// <para>
/// <b>為什麼不用 <c>if (...) return;</c></b>：那會讓沒跑到的測試在報告上顯示為「通過」，
/// `dotnet test` 的「略過 0」因此是騙人的——看報告的人會以為這些整合測試每次都驗過了。
/// 用 Skip 才能讓報告誠實反映「哪些跑了、哪些沒跑」。
/// </para>
/// <para>
/// Skip 的判斷發生在**測試探索階段**（建構此 attribute 時），所以整個測試不會被執行。
/// </para>
/// </summary>
public class RequiresTestDatabaseFactAttribute : FactAttribute
{
    /// <summary>
    /// 提供連線字串的環境變數名稱。
    /// </summary>
    public const string ConnectionStringVariable = "TRADELOG_TEST_DB";

    /// <summary>
    /// 建立 attribute；未設定環境變數時設定 <c>Skip</c> 原因。
    /// </summary>
    public RequiresTestDatabaseFactAttribute()
    {
        if (string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(ConnectionStringVariable)))
        {
            Skip = $"未設定 {ConnectionStringVariable}，略過需要真實 PostgreSQL 的整合測試。"
                   + "設定連線字串後重跑即可執行（見 DatabaseBackedLedgerTests 的類別註解）。";
        }
    }
}
