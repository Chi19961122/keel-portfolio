using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// OAuth 授權請求參數（Parameter）。同意頁把 Claude 帶來的查詢參數原樣轉交，名稱沿用 OAuth 規格的 snake_case。
/// </summary>
public class OAuthAuthorizeParameter
{
    /// <summary>
    /// 回應類型（只接受 code）。
    /// </summary>
    [FromQuery(Name = "response_type")]
    [JsonPropertyName("response_type")]
    public string? ResponseType { get; set; }

    /// <summary>
    /// 客戶端身分文件網址。
    /// </summary>
    [FromQuery(Name = "client_id")]
    [JsonPropertyName("client_id")]
    public string? ClientId { get; set; }

    /// <summary>
    /// 回呼網址。
    /// </summary>
    [FromQuery(Name = "redirect_uri")]
    [JsonPropertyName("redirect_uri")]
    public string? RedirectUri { get; set; }

    /// <summary>
    /// PKCE code_challenge。
    /// </summary>
    [FromQuery(Name = "code_challenge")]
    [JsonPropertyName("code_challenge")]
    public string? CodeChallenge { get; set; }

    /// <summary>
    /// PKCE 方法（只接受 S256）。
    /// </summary>
    [FromQuery(Name = "code_challenge_method")]
    [JsonPropertyName("code_challenge_method")]
    public string? CodeChallengeMethod { get; set; }

    /// <summary>
    /// 請求的權限範圍（空白分隔）。
    /// </summary>
    [FromQuery(Name = "scope")]
    [JsonPropertyName("scope")]
    public string? Scope { get; set; }

    /// <summary>
    /// 通行證對象（RFC 8707）。
    /// </summary>
    [FromQuery(Name = "resource")]
    [JsonPropertyName("resource")]
    public string? Resource { get; set; }

    /// <summary>
    /// 客戶端的 state，原樣帶回。
    /// </summary>
    [FromQuery(Name = "state")]
    [JsonPropertyName("state")]
    public string? State { get; set; }
}
