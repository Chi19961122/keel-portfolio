namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 使用者資料模型（DataModel）— 對應 <c>users</c> 資料表。
/// </summary>
public class UserDataModel
{
    /// <summary>
    /// 使用者主鍵。
    /// </summary>
    public long Id { get; set; }

    /// <summary>
    /// 電子郵件（登入帳號）。
    /// </summary>
    public string Email { get; set; } = string.Empty;

    /// <summary>
    /// BCrypt 密碼雜湊。
    /// </summary>
    public string PasswordHash { get; set; } = string.Empty;

    /// <summary>
    /// 顯示名稱。
    /// </summary>
    public string DisplayName { get; set; } = string.Empty;

    /// <summary>
    /// 是否為管理員。
    /// </summary>
    public bool IsAdmin { get; set; }

    /// <summary>
    /// 是否為公開展示用的示範帳號（唯讀展示模式）。
    /// 其密碼公開，故不得由登入者變更密碼或電子郵件，否則帳號會被劫持。
    /// </summary>
    public bool IsDemo { get; set; }

    /// <summary>
    /// 權杖版本號（token version）。改密碼／重設／改 email 後遞增，
    /// 使既有 JWT（其 <c>ver</c> claim 為舊值）於下一次請求驗證時失效。
    /// </summary>
    public int TokenVersion { get; set; }
}
