namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// admin 產生密碼重設連結的回應模型（ViewModel）。
/// <c>Token</c> 為明文，僅於產生當下回傳一次（前端組成重設連結供複製轉交）。
/// </summary>
public class ResetLinkViewModel
{
    /// <summary>
    /// 明文重設 token（僅此一次可見）。
    /// </summary>
    public string Token { get; init; } = string.Empty;

    /// <summary>
    /// 連結到期時間。
    /// </summary>
    public DateTimeOffset ExpiresAt { get; init; }
}
