namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// admin 產生密碼重設連結的結果（Dto）。
/// <c>Token</c> 為明文，僅於產生當下回傳一次（DB 只存其 SHA-256 雜湊，明文不落庫、不進 log）。
/// </summary>
public class ResetLinkDto
{
    /// <summary>
    /// 明文重設 token（前端組成重設連結供複製轉交；僅此一次可見）。
    /// </summary>
    public string Token { get; set; } = string.Empty;

    /// <summary>
    /// 連結到期時間。
    /// </summary>
    public DateTimeOffset ExpiresAt { get; set; }
}
