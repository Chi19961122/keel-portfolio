namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 同意頁用的授權請求檢查結果（ViewModel）。
/// </summary>
public class OAuthAuthorizationPreviewViewModel
{
    /// <summary>
    /// 請求是否有效。
    /// </summary>
    public bool IsValid { get; set; }

    /// <summary>
    /// OAuth 錯誤碼（無效時）。
    /// </summary>
    public string? Error { get; set; }

    /// <summary>
    /// 錯誤說明（無效時）。
    /// </summary>
    public string? ErrorDescription { get; set; }

    /// <summary>
    /// 可以把錯誤帶回客戶端時的導向網址；為 <c>null</c> 時只能顯示在頁面上。
    /// </summary>
    public string? ErrorRedirectUrl { get; set; }

    /// <summary>
    /// 客戶端名稱。
    /// </summary>
    public string ClientName { get; set; } = string.Empty;

    /// <summary>
    /// 客戶端身分文件網址的主機。
    /// </summary>
    public string ClientHost { get; set; } = string.Empty;

    /// <summary>
    /// 回呼網址的主機。
    /// </summary>
    public string RedirectHost { get; set; } = string.Empty;

    /// <summary>
    /// 回呼網址是否只在本機。
    /// </summary>
    public bool IsLoopbackRedirect { get; set; }

    /// <summary>
    /// 將授與的權限範圍。
    /// </summary>
    public IReadOnlyList<string> Scopes { get; set; } = [];
}
