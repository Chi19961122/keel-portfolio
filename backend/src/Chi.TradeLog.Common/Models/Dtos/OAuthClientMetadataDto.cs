namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 驗證通過的客戶端身分文件（CIMD）內容。
/// </summary>
public class OAuthClientMetadataDto
{
    /// <summary>
    /// 客戶端身分文件網址（client_id）。
    /// </summary>
    public string ClientId { get; set; } = string.Empty;

    /// <summary>
    /// 客戶端名稱。
    /// </summary>
    public string ClientName { get; set; } = string.Empty;

    /// <summary>
    /// 允許的回呼網址。
    /// </summary>
    public IReadOnlyList<string> RedirectUris { get; set; } = [];
}
