namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 驗證成功的個人存取金鑰所代表的使用者身分（Dto）。
/// </summary>
public class ApiTokenIdentityDto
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
}
