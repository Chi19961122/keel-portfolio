namespace Chi.TradeLog.Tests.TestDoubles;

/// <summary>
/// 可設定「現在時間」的 <see cref="TimeProvider"/> 測試替身，
/// 讓 token 到期界線等時間相依邏輯可被確定性測試（不依賴真實時鐘）。
/// </summary>
public class StubTimeProvider : TimeProvider
{
    /// <summary>
    /// 目前的「現在時間」（測試可讀寫以模擬時間推進）。
    /// </summary>
    public DateTimeOffset Now { get; set; }

    /// <summary>
    /// 以指定的起始時間建立假時鐘。
    /// </summary>
    public StubTimeProvider(DateTimeOffset now) => Now = now;

    /// <summary>
    /// 回傳 <see cref="Now"/>。
    /// </summary>
    public override DateTimeOffset GetUtcNow() => Now;
}
