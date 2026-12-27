namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// 自助註冊的資訊模型（InfoModel）。
/// 刻意不含管理員旗標——自助註冊一律建立非管理員帳號，
/// 呼叫端無從透過此模型指定 <c>is_admin</c>（防止經參數提權）。
/// </summary>
public class RegisterUserInfo
{
    /// <summary>
    /// 電子郵件（登入帳號）。
    /// </summary>
    public string Email { get; set; } = string.Empty;

    /// <summary>
    /// 密碼（由使用者自行提供）。
    /// </summary>
    public string Password { get; set; } = string.Empty;

    /// <summary>
    /// 顯示名稱。
    /// </summary>
    public string DisplayName { get; set; } = string.Empty;
}
