namespace Chi.TradeLog.Common.Options;

/// <summary>
/// 安全標頭設定物件（Options）— 綁定 appsettings 的 <c>Security</c> 區段。
/// </summary>
public class SecurityHeaderOptions
{
    /// <summary>
    /// 設定區段名稱。
    /// </summary>
    public const string SectionName = "Security";

    /// <summary>
    /// 是否以 <c>Content-Security-Policy-Report-Only</c> 取代強制模式送出。
    /// <para>
    /// 預設 <c>false</c>（強制）——刻意不預設為 Report-Only，否則一旦忘記切回來，
    /// 就會長期出貨一個完全不生效的資安控制、卻看起來像已經有 CSP。
    /// </para>
    /// <para>
    /// 首次部署到新環境時可用 <c>Security__CspReportOnly=true</c> 先觀察一輪
    /// （跑完整冒煙、確認 console 沒有 violation），再移除該環境變數翻成強制。
    /// </para>
    /// </summary>
    public bool CspReportOnly { get; set; }
}
