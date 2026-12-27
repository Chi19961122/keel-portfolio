using System.Text.Json.Serialization;

namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 換發失敗回應（ViewModel，RFC 6749 §5.2）。
/// </summary>
public class OAuthErrorViewModel
{
    /// <summary>
    /// OAuth 錯誤碼。
    /// </summary>
    [JsonPropertyName("error")]
    public string Error { get; set; } = string.Empty;

    /// <summary>
    /// 錯誤說明。
    /// </summary>
    [JsonPropertyName("error_description")]
    public string? ErrorDescription { get; set; }
}
