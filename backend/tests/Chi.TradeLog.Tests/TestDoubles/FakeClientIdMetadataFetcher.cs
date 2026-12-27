using System.Text.Json;
using Chi.TradeLog.Services.OAuth;

namespace Chi.TradeLog.Tests.TestDoubles;

/// <summary>
/// 假的客戶端身分文件抓取器：預設提供一份「像 Claude」的身分文件，可另加或改寫。
/// </summary>
public class FakeClientIdMetadataFetcher : IClientIdMetadataFetcher
{
    /// <summary>
    /// 預設的客戶端身分文件網址。
    /// </summary>
    public const string ClaudeClientId = "https://claude.ai/oauth/test-client-metadata";

    /// <summary>
    /// Claude 網頁版的回呼網址。
    /// </summary>
    public const string ClaudeCallback = "https://claude.ai/api/mcp/auth_callback";

    /// <summary>
    /// 身分文件內容，以網址為鍵；沒有的網址回傳 <c>null</c>（等同抓取失敗）。
    /// </summary>
    public Dictionary<string, string> Documents { get; } = new()
    {
        [ClaudeClientId] = JsonSerializer.Serialize(new
        {
            client_id = ClaudeClientId,
            client_name = "Claude",
            redirect_uris = new[] { ClaudeCallback, "http://localhost/callback", "http://127.0.0.1/callback" },
            grant_types = new[] { "authorization_code", "refresh_token" },
            response_types = new[] { "code" },
            token_endpoint_auth_method = "none",
        }),
    };

    /// <summary>
    /// 抓取次數（確認不可信的 client_id 根本不會被抓）。
    /// </summary>
    public int FetchCount { get; private set; }

    /// <summary>
    /// 回傳預先放好的身分文件。
    /// </summary>
    public Task<string?> FetchAsync(Uri clientId, CancellationToken cancellationToken = default)
    {
        FetchCount++;
        return Task.FromResult(Documents.TryGetValue(clientId.AbsoluteUri, out var json) ? json : null);
    }
}
