namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 換發結果（Dto）：成功時帶通行證明文（只在這次回應出現），失敗時帶 OAuth 錯誤碼。
/// </summary>
public class OAuthTokenResultDto
{
    /// <summary>
    /// 是否成功。
    /// </summary>
    public bool Succeeded { get; set; }

    /// <summary>
    /// OAuth 錯誤碼（invalid_request、invalid_grant、unsupported_grant_type、invalid_target 等）。
    /// </summary>
    public string? Error { get; set; }

    /// <summary>
    /// 錯誤說明。
    /// </summary>
    public string? ErrorDescription { get; set; }

    /// <summary>
    /// 存取通行證明文。
    /// </summary>
    public string? AccessToken { get; set; }

    /// <summary>
    /// 存取通行證有效秒數。
    /// </summary>
    public int ExpiresIn { get; set; }

    /// <summary>
    /// 換發通行證明文。
    /// </summary>
    public string? RefreshToken { get; set; }

    /// <summary>
    /// 授與的權限範圍（空白分隔）。
    /// </summary>
    public string? Scope { get; set; }
}
