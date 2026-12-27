using System.Net;
using System.Net.Http.Headers;
using System.Net.Sockets;
using Chi.TradeLog.Services.OAuth;
using Microsoft.Extensions.Caching.Memory;

namespace Chi.TradeLog.Api.OAuth;

/// <summary>
/// 以 HTTPS 抓取客戶端身分文件（CIMD）。防 SSRF：連線前檢查解析出的每個位址都是公開位址、不跟隨轉址、
/// 5 秒逾時、64 KB 上限；依回應的 Cache-Control max-age 快取（介於 1 分鐘與 1 天之間，未提供時 10 分鐘）。
/// 主機白名單（只信任 claude.ai）在呼叫前已由 <see cref="OAuthClientRules.TryParseTrustedClientId"/> 檢查。
/// </summary>
public class HttpClientIdMetadataFetcher : IClientIdMetadataFetcher
{
    /// <summary>
    /// 具名 HttpClient 的名稱。
    /// </summary>
    public const string HttpClientName = "oauth-cimd";

    private static readonly TimeSpan DefaultCacheDuration = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan MinCacheDuration = TimeSpan.FromMinutes(1);
    private static readonly TimeSpan MaxCacheDuration = TimeSpan.FromDays(1);

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IMemoryCache _cache;
    private readonly ILogger<HttpClientIdMetadataFetcher> _logger;

    /// <summary>
    /// 建立身分文件抓取器。
    /// </summary>
    public HttpClientIdMetadataFetcher(
        IHttpClientFactory httpClientFactory,
        IMemoryCache cache,
        ILogger<HttpClientIdMetadataFetcher> logger)
    {
        _httpClientFactory = httpClientFactory;
        _cache = cache;
        _logger = logger;
    }

    /// <summary>
    /// 抓取身分文件；任何失敗都回傳 <c>null</c>。
    /// </summary>
    public async Task<string?> FetchAsync(Uri clientId, CancellationToken cancellationToken = default)
    {
        var cacheKey = "oauth-cimd:" + clientId.AbsoluteUri;
        if (_cache.TryGetValue(cacheKey, out string? cached))
        {
            return cached;
        }

        try
        {
            var client = _httpClientFactory.CreateClient(HttpClientName);
            using var request = new HttpRequestMessage(HttpMethod.Get, clientId);
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
            if (response.StatusCode != HttpStatusCode.OK)
            {
                _logger.LogWarning("客戶端身分文件 {ClientId} 回應 {Status}。", clientId, (int)response.StatusCode);
                return null;
            }

            if (response.Content.Headers.ContentLength is > OAuthClientRules.MaxMetadataBytes)
            {
                return null;
            }

            var json = await ReadLimitedAsync(response.Content, cancellationToken);
            if (json is null)
            {
                return null;
            }

            if (CacheDuration(response.Headers.CacheControl) is { } duration)
            {
                _cache.Set(cacheKey, json, duration);
            }

            return json;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or IOException or InvalidOperationException)
        {
            _logger.LogWarning(ex, "抓取客戶端身分文件 {ClientId} 失敗。", clientId);
            return null;
        }
    }

    /// <summary>
    /// 設定具名 HttpClient 的連線處理器：不跟隨轉址、只連公開位址。
    /// </summary>
    public static SocketsHttpHandler CreateHandler() => new()
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        ConnectTimeout = TimeSpan.FromSeconds(5),
        ConnectCallback = ConnectToPublicAddressAsync,
    };

    /// <summary>
    /// 位址是否為可公開路由的位址（排除迴路、私有、鏈路本機、CGNAT、多播與保留位址）。
    /// </summary>
    public static bool IsPublicAddress(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6)
        {
            address = address.MapToIPv4();
        }

        if (IPAddress.IsLoopback(address) || address.Equals(IPAddress.Any) || address.Equals(IPAddress.IPv6Any))
        {
            return false;
        }

        if (address.AddressFamily == AddressFamily.InterNetwork)
        {
            var b = address.GetAddressBytes();
            return b[0] switch
            {
                0 or 10 or 127 => false,
                100 when b[1] >= 64 && b[1] <= 127 => false,   // 100.64.0.0/10 CGNAT
                169 when b[1] == 254 => false,                 // 鏈路本機（含雲端中繼資料 169.254.169.254）
                172 when b[1] >= 16 && b[1] <= 31 => false,
                192 when b[1] == 168 => false,
                192 when b[1] == 0 && (b[2] == 0 || b[2] == 2) => false,
                198 when b[1] == 18 || b[1] == 19 => false,
                198 when b[1] == 51 && b[2] == 100 => false,
                203 when b[1] == 0 && b[2] == 113 => false,
                >= 224 => false,                               // 多播與保留
                _ => true,
            };
        }

        if (address.AddressFamily == AddressFamily.InterNetworkV6)
        {
            var b = address.GetAddressBytes();
            return address.IsIPv6LinkLocal is false
                   && address.IsIPv6SiteLocal is false
                   && address.IsIPv6Multicast is false
                   && (b[0] & 0xFE) != 0xFC                     // fc00::/7 唯一本機位址
                   && !(b[0] == 0x20 && b[1] == 0x01 && b[2] == 0x0D && b[3] == 0xB8); // 2001:db8::/32 文件用
        }

        return false;
    }

    private static async ValueTask<Stream> ConnectToPublicAddressAsync(SocketsHttpConnectionContext context, CancellationToken cancellationToken)
    {
        var addresses = await Dns.GetHostAddressesAsync(context.DnsEndPoint.Host, cancellationToken);
        if (addresses.Length == 0 || addresses.Any(address => IsPublicAddress(address) is false))
        {
            throw new HttpRequestException($"客戶端身分文件主機 {context.DnsEndPoint.Host} 解析到非公開位址，拒絕連線。");
        }

        var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
        try
        {
            await socket.ConnectAsync(addresses, context.DnsEndPoint.Port, cancellationToken);
            return new NetworkStream(socket, ownsSocket: true);
        }
        catch
        {
            socket.Dispose();
            throw;
        }
    }

    private static async Task<string?> ReadLimitedAsync(HttpContent content, CancellationToken cancellationToken)
    {
        await using var stream = await content.ReadAsStreamAsync(cancellationToken);
        using var buffer = new MemoryStream();
        var chunk = new byte[8192];
        int read;
        while ((read = await stream.ReadAsync(chunk, cancellationToken)) > 0)
        {
            buffer.Write(chunk, 0, read);
            if (buffer.Length > OAuthClientRules.MaxMetadataBytes)
            {
                return null;
            }
        }

        return System.Text.Encoding.UTF8.GetString(buffer.ToArray());
    }

    private static TimeSpan? CacheDuration(CacheControlHeaderValue? cacheControl)
    {
        if (cacheControl is { NoStore: true } or { NoCache: true })
        {
            return null;
        }

        var maxAge = cacheControl?.MaxAge ?? DefaultCacheDuration;
        return maxAge < MinCacheDuration ? MinCacheDuration : maxAge > MaxCacheDuration ? MaxCacheDuration : maxAge;
    }
}
