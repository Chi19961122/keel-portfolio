using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// OAuth 換發請求參數（Parameter），<c>application/x-www-form-urlencoded</c>，名稱沿用 OAuth 規格。
/// </summary>
public class OAuthTokenParameter
{
    /// <summary>
    /// authorization_code 或 refresh_token。
    /// </summary>
    [FromForm(Name = "grant_type")]
    public string? GrantType { get; set; }

    /// <summary>
    /// 授權碼。
    /// </summary>
    [FromForm(Name = "code")]
    public string? Code { get; set; }

    /// <summary>
    /// 授權時的回呼網址。
    /// </summary>
    [FromForm(Name = "redirect_uri")]
    public string? RedirectUri { get; set; }

    /// <summary>
    /// 客戶端身分文件網址。
    /// </summary>
    [FromForm(Name = "client_id")]
    public string? ClientId { get; set; }

    /// <summary>
    /// PKCE code_verifier。
    /// </summary>
    [FromForm(Name = "code_verifier")]
    public string? CodeVerifier { get; set; }

    /// <summary>
    /// 換發通行證。
    /// </summary>
    [FromForm(Name = "refresh_token")]
    public string? RefreshToken { get; set; }

    /// <summary>
    /// 通行證對象（RFC 8707）。
    /// </summary>
    [FromForm(Name = "resource")]
    public string? Resource { get; set; }
}
