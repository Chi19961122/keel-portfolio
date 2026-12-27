namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 一次性授權碼（DataModel，對應 <c>oauth_authorization_codes</c>）。
/// </summary>
public class OAuthAuthorizationCodeDataModel
{
    /// <summary>
    /// 授權碼明文的 SHA-256（小寫 hex）。
    /// </summary>
    public string CodeHash { get; set; } = string.Empty;

    /// <summary>
    /// 同意授權的使用者 ID。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 客戶端身分文件網址（client_id）。
    /// </summary>
    public string ClientId { get; set; } = string.Empty;

    /// <summary>
    /// 客戶端名稱（顯示用）。
    /// </summary>
    public string ClientName { get; set; } = string.Empty;

    /// <summary>
    /// 授權請求的回呼網址。
    /// </summary>
    public string RedirectUri { get; set; } = string.Empty;

    /// <summary>
    /// PKCE S256 的 code_challenge。
    /// </summary>
    public string CodeChallenge { get; set; } = string.Empty;

    /// <summary>
    /// 同意的權限範圍（空白分隔）。
    /// </summary>
    public string Scope { get; set; } = string.Empty;

    /// <summary>
    /// 通行證對象（MCP 網址）。
    /// </summary>
    public string Resource { get; set; } = string.Empty;

    /// <summary>
    /// 到期時間。
    /// </summary>
    public DateTimeOffset ExpiresAt { get; set; }

    /// <summary>
    /// 兌換時間；NULL 表示尚未使用。
    /// </summary>
    public DateTimeOffset? UsedAt { get; set; }

    /// <summary>
    /// 兌換後建立的連線 ID。
    /// </summary>
    public long? GrantId { get; set; }
}
