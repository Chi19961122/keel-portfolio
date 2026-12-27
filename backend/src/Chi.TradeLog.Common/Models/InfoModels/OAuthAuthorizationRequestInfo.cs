namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// OAuth 授權請求（InfoModel）：Claude 帶到 <c>/oauth/authorize</c> 的參數，由同意頁轉交後端。
/// </summary>
public class OAuthAuthorizationRequestInfo
{
    /// <summary>
    /// 回應類型（只接受 code）。
    /// </summary>
    public string? ResponseType { get; set; }

    /// <summary>
    /// 客戶端身分文件網址。
    /// </summary>
    public string? ClientId { get; set; }

    /// <summary>
    /// 回呼網址。
    /// </summary>
    public string? RedirectUri { get; set; }

    /// <summary>
    /// PKCE code_challenge。
    /// </summary>
    public string? CodeChallenge { get; set; }

    /// <summary>
    /// PKCE 方法（只接受 S256）。
    /// </summary>
    public string? CodeChallengeMethod { get; set; }

    /// <summary>
    /// 請求的權限範圍（空白分隔）。
    /// </summary>
    public string? Scope { get; set; }

    /// <summary>
    /// 通行證對象（RFC 8707）。
    /// </summary>
    public string? Resource { get; set; }

    /// <summary>
    /// 客戶端的 state，原樣帶回。
    /// </summary>
    public string? State { get; set; }
}
