namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// OAuth 換發請求（InfoModel）：<c>POST /oauth/token</c> 的表單參數。
/// </summary>
public class OAuthTokenRequestInfo
{
    /// <summary>
    /// authorization_code 或 refresh_token。
    /// </summary>
    public string? GrantType { get; set; }

    /// <summary>
    /// 授權碼。
    /// </summary>
    public string? Code { get; set; }

    /// <summary>
    /// 授權時的回呼網址（必須完全相同）。
    /// </summary>
    public string? RedirectUri { get; set; }

    /// <summary>
    /// 客戶端身分文件網址。
    /// </summary>
    public string? ClientId { get; set; }

    /// <summary>
    /// PKCE code_verifier。
    /// </summary>
    public string? CodeVerifier { get; set; }

    /// <summary>
    /// 換發通行證。
    /// </summary>
    public string? RefreshToken { get; set; }

    /// <summary>
    /// 通行證對象（RFC 8707）。
    /// </summary>
    public string? Resource { get; set; }
}
