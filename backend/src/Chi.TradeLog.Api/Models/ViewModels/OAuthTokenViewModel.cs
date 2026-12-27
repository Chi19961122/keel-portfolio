using System.Text.Json.Serialization;

namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 換發成功回應（ViewModel，RFC 6749 §5.1，欄位名 snake_case）。
/// </summary>
public class OAuthTokenViewModel
{
    /// <summary>
    /// 存取通行證。
    /// </summary>
    [JsonPropertyName("access_token")]
    public string AccessToken { get; set; } = string.Empty;

    /// <summary>
    /// 通行證類型（Bearer）。
    /// </summary>
    [JsonPropertyName("token_type")]
    public string TokenType { get; set; } = "Bearer";

    /// <summary>
    /// 存取通行證有效秒數。
    /// </summary>
    [JsonPropertyName("expires_in")]
    public int ExpiresIn { get; set; }

    /// <summary>
    /// 換發通行證。
    /// </summary>
    [JsonPropertyName("refresh_token")]
    public string RefreshToken { get; set; } = string.Empty;

    /// <summary>
    /// 授與的權限範圍（空白分隔）。
    /// </summary>
    [JsonPropertyName("scope")]
    public string Scope { get; set; } = string.Empty;
}
