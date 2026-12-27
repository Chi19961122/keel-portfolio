namespace Chi.TradeLog.Common.Options;

/// <summary>
/// 認證行為設定物件（Options）— 綁定 appsettings 的 <c>Auth</c> 區段。
/// </summary>
public class AuthOptions
{
    /// <summary>
    /// 設定區段名稱。
    /// </summary>
    public const string SectionName = "Auth";

    /// <summary>
    /// 是否開放自助註冊（POST /api/auth/register）。
    /// 公開部署可用環境變數 <c>Auth__RegistrationEnabled=false</c> 關閉，關閉後該端點回 403。
    /// </summary>
    public bool RegistrationEnabled { get; set; } = true;
}
