using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;

namespace Chi.TradeLog.Services.OAuth;

/// <summary>
/// MCP OAuth 授權伺服器的業務邏輯：檢查授權請求、發授權碼、換發與輪替通行證、驗證存取通行證、管理連線。
/// </summary>
public interface IOAuthService
{
    /// <summary>
    /// 檢查授權請求（客戶端身分文件、回呼網址、PKCE、權限範圍、對象），供同意頁顯示。
    /// </summary>
    Task<OAuthAuthorizationPreviewDto> PreviewAsync(OAuthAuthorizationRequestInfo request, CancellationToken cancellationToken = default);

    /// <summary>
    /// 使用者按下「允許」：重新檢查請求後發出一次性授權碼，回傳導向回呼網址的網址。示範帳號不能授權。
    /// </summary>
    Task<OAuthRedirectResultDto> ApproveAsync(long userId, bool isDemo, OAuthAuthorizationRequestInfo request, CancellationToken cancellationToken = default);

    /// <summary>
    /// 使用者按下「拒絕」：回傳帶 access_denied 的導向網址。
    /// </summary>
    Task<OAuthRedirectResultDto> DenyAsync(OAuthAuthorizationRequestInfo request, CancellationToken cancellationToken = default);

    /// <summary>
    /// 換發端點：authorization_code 換第一組通行證，或 refresh_token 輪替。
    /// </summary>
    Task<OAuthTokenResultDto> ExchangeAsync(OAuthTokenRequestInfo request, CancellationToken cancellationToken = default);

    /// <summary>
    /// 驗證存取通行證；無效、過期、連線已中斷或對象不符時回傳 <c>null</c>。
    /// </summary>
    Task<OAuthTokenIdentityDto?> AuthenticateAsync(string accessToken, CancellationToken cancellationToken = default);

    /// <summary>
    /// 列出使用者已連線的 AI 應用程式。
    /// </summary>
    Task<IReadOnlyList<OAuthGrantDto>> ListGrantsAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 中斷使用者的一個連線；不存在或不屬於該使用者時回傳 <c>false</c>。
    /// </summary>
    Task<bool> RevokeGrantAsync(long userId, long grantId, CancellationToken cancellationToken = default);
}
