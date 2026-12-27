namespace Chi.TradeLog.Services.OAuth;

/// <summary>
/// 抓取客戶端身分文件（CIMD）的原始 JSON。實作負責防 SSRF、逾時、大小上限與快取；
/// 內容驗證由 <see cref="OAuthClientRules.ParseMetadata"/> 負責。
/// </summary>
public interface IClientIdMetadataFetcher
{
    /// <summary>
    /// 抓取身分文件；任何失敗（連不上、非 200、轉址、超過大小、非公開位址）都回傳 <c>null</c>。
    /// </summary>
    Task<string?> FetchAsync(Uri clientId, CancellationToken cancellationToken = default);
}
