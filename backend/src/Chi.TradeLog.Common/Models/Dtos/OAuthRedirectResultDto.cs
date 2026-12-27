namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 使用者按下「允許」或「拒絕」後的結果（Dto）。
/// </summary>
public class OAuthRedirectResultDto
{
    /// <summary>
    /// 是否成功產生導向網址。
    /// </summary>
    public bool Succeeded { get; set; }

    /// <summary>
    /// 示範帳號不能授權。
    /// </summary>
    public bool IsDemoAccount { get; set; }

    /// <summary>
    /// 要導向的回呼網址（含 code 或 error、state、iss）。
    /// </summary>
    public string? RedirectUrl { get; set; }

    /// <summary>
    /// 請求無效時的檢查結果。
    /// </summary>
    public OAuthAuthorizationPreviewDto? Preview { get; set; }
}
