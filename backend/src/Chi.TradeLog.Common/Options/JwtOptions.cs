namespace Chi.TradeLog.Common.Options;

/// <summary>
/// JWT 設定物件（Options）— 綁定 appsettings 的 <c>Jwt</c> 區段。
/// </summary>
public class JwtOptions
{
    /// <summary>
    /// 設定區段名稱。
    /// </summary>
    public const string SectionName = "Jwt";

    /// <summary>
    /// 簽章金鑰（HS256，長度需足夠）。
    /// </summary>
    public string Key { get; set; } = string.Empty;

    /// <summary>
    /// 發行者。
    /// </summary>
    public string Issuer { get; set; } = "Chi.TradeLog";

    /// <summary>
    /// 目標對象。
    /// </summary>
    public string Audience { get; set; } = "Chi.TradeLog";

    /// <summary>
    /// 權杖有效分鐘數。
    /// </summary>
    public int ExpiryMinutes { get; set; } = 720;

    /// <summary>
    /// 登入時勾選「記住我」的權杖有效分鐘數（預設 30 天）。
    /// 未勾選者仍用 <see cref="ExpiryMinutes"/>。拉長效期的前提是權杖版本號撤銷機制仍在：
    /// 改密碼／改 email／重設密碼會 bump <c>token_version</c>，既有權杖不論剩多久都立即失效。
    /// </summary>
    public int RememberExpiryMinutes { get; set; } = 43200;

    /// <summary>
    /// 展示站限定唯一可簽發權杖的示範帳號。一般業務回歸測試不設定此欄位。
    /// </summary>
    public string? DemoEmailOnly { get; set; }
}
