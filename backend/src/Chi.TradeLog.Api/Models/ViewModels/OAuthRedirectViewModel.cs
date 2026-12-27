namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 同意或拒絕後要導向的回呼網址（ViewModel）。
/// </summary>
public class OAuthRedirectViewModel
{
    /// <summary>
    /// 回呼網址（含 code 或 error、state、iss）。
    /// </summary>
    public string RedirectUrl { get; set; } = string.Empty;
}
