using System.Text.Json.Serialization;

namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// OAuth 2.0 授權伺服器中繼資料（RFC 8414），欄位名依規格使用 snake_case。
/// </summary>
public class AuthorizationServerMetadataViewModel
{
    /// <summary>
    /// 授權伺服器識別碼，必須與 well-known 網址的根相同。
    /// </summary>
    [JsonPropertyName("issuer")]
    public string Issuer { get; set; } = string.Empty;

    /// <summary>
    /// 授權端點（使用者登入並同意的頁面）。
    /// </summary>
    [JsonPropertyName("authorization_endpoint")]
    public string AuthorizationEndpoint { get; set; } = string.Empty;

    /// <summary>
    /// 換發端點（授權碼與換發通行證換取存取通行證）。
    /// </summary>
    [JsonPropertyName("token_endpoint")]
    public string TokenEndpoint { get; set; } = string.Empty;

    /// <summary>
    /// 支援的權限範圍。
    /// </summary>
    [JsonPropertyName("scopes_supported")]
    public string[] ScopesSupported { get; set; } = [];

    /// <summary>
    /// 支援的回應類型（只有授權碼）。
    /// </summary>
    [JsonPropertyName("response_types_supported")]
    public string[] ResponseTypesSupported { get; set; } = [];

    /// <summary>
    /// 支援的授權類型。
    /// </summary>
    [JsonPropertyName("grant_types_supported")]
    public string[] GrantTypesSupported { get; set; } = [];

    /// <summary>
    /// 支援的 PKCE 方法（只有 S256）。缺這個欄位時 MCP 客戶端會拒絕繼續。
    /// </summary>
    [JsonPropertyName("code_challenge_methods_supported")]
    public string[] CodeChallengeMethodsSupported { get; set; } = [];

    /// <summary>
    /// 換發端點的客戶端驗證方式（公開客戶端：none）。Claude 要看到 none 才使用 CIMD。
    /// </summary>
    [JsonPropertyName("token_endpoint_auth_methods_supported")]
    public string[] TokenEndpointAuthMethodsSupported { get; set; } = [];

    /// <summary>
    /// 支援以 HTTPS 網址當 client_id 的客戶端身分文件（CIMD）。
    /// </summary>
    [JsonPropertyName("client_id_metadata_document_supported")]
    public bool ClientIdMetadataDocumentSupported { get; set; }

    /// <summary>
    /// 授權回應帶 iss 參數（RFC 9207），防混用攻擊。
    /// </summary>
    [JsonPropertyName("authorization_response_iss_parameter_supported")]
    public bool AuthorizationResponseIssParameterSupported { get; set; }
}
