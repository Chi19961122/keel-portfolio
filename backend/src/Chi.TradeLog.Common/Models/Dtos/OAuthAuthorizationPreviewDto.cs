namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 授權請求的檢查結果（Dto）：同意頁據此顯示內容，或顯示錯誤。
/// </summary>
public class OAuthAuthorizationPreviewDto
{
    /// <summary>
    /// 請求是否有效、可以讓使用者同意。
    /// </summary>
    public bool IsValid { get; set; }

    /// <summary>
    /// OAuth 錯誤碼（無效時）。
    /// </summary>
    public string? Error { get; set; }

    /// <summary>
    /// 錯誤說明（無效時，給人看）。
    /// </summary>
    public string? ErrorDescription { get; set; }

    /// <summary>
    /// 無效但可以把錯誤帶回客戶端時的導向網址；client_id 或回呼網址本身不可信時為 <c>null</c>，只能顯示在頁面上。
    /// </summary>
    public string? ErrorRedirectUrl { get; set; }

    /// <summary>
    /// 客戶端名稱（例：Claude）。
    /// </summary>
    public string ClientName { get; set; } = string.Empty;

    /// <summary>
    /// 客戶端身分文件網址的主機（例：claude.ai）。
    /// </summary>
    public string ClientHost { get; set; } = string.Empty;

    /// <summary>
    /// 回呼網址的主機（規格要求同意頁明確顯示）。
    /// </summary>
    public string RedirectHost { get; set; } = string.Empty;

    /// <summary>
    /// 回呼網址是否只在本機（Claude Code 等），同意頁要多一句提醒。
    /// </summary>
    public bool IsLoopbackRedirect { get; set; }

    /// <summary>
    /// 將授與的權限範圍。
    /// </summary>
    public IReadOnlyList<string> Scopes { get; set; } = [];
}
