namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 以金鑰雜湊查到的有效金鑰與其使用者身分（DataModel，join <c>api_tokens</c> 與 <c>users</c>）。
/// </summary>
public class ApiTokenIdentityDataModel
{
    /// <summary>
    /// 金鑰 ID。
    /// </summary>
    public long TokenId { get; set; }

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
    /// 金鑰最後使用時間。
    /// </summary>
    public DateTimeOffset? LastUsedAt { get; set; }
}
