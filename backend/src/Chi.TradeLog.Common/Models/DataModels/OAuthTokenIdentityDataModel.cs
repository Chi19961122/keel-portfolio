namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 以通行證雜湊查到的有效連線與使用者身分（DataModel，join <c>oauth_tokens</c>、<c>oauth_grants</c> 與 <c>users</c>）。
/// </summary>
public class OAuthTokenIdentityDataModel
{
    /// <summary>
    /// 連線 ID。
    /// </summary>
    public long GrantId { get; set; }

    /// <summary>
    /// 使用者 ID。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 使用者 email。
    /// </summary>
    public string Email { get; set; } = string.Empty;

    /// <summary>
    /// 使用者顯示名稱。
    /// </summary>
    public string DisplayName { get; set; } = string.Empty;

    /// <summary>
    /// 是否為示範帳號。
    /// </summary>
    public bool IsDemo { get; set; }

    /// <summary>
    /// 客戶端身分文件網址（client_id）。
    /// </summary>
    public string ClientId { get; set; } = string.Empty;

    /// <summary>
    /// 同意的權限範圍（空白分隔）。
    /// </summary>
    public string Scope { get; set; } = string.Empty;

    /// <summary>
    /// 通行證對象（MCP 網址）。
    /// </summary>
    public string Resource { get; set; } = string.Empty;

    /// <summary>
    /// 連線最後使用時間。
    /// </summary>
    public DateTimeOffset? LastUsedAt { get; set; }
}
