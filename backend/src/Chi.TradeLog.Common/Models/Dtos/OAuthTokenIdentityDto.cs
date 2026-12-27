namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// OAuth 存取通行證驗證通過後的身分（Dto）。
/// </summary>
public class OAuthTokenIdentityDto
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
    /// 授與的權限範圍（空白分隔）。
    /// </summary>
    public string Scope { get; set; } = string.Empty;
}
