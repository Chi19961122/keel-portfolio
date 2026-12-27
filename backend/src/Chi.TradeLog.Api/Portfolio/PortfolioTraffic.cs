using System.Globalization;
using System.Net;
using System.Threading.RateLimiting;
using Microsoft.Extensions.FileProviders;

namespace Chi.TradeLog.Api.Portfolio;

/// <summary>
/// 公開示範站的額度只在單一應用程式執行個體內生效。只在示範模式註冊及啟用。
/// </summary>
public static class PortfolioTraffic
{
    /// <summary>
    /// 由容器管理限流器的生命週期，各服務執行個體獨立計數。
    /// </summary>
    public static IServiceCollection AddPortfolioTraffic(this IServiceCollection services)
        => services.AddSingleton<PortfolioTrafficLimits>();

    /// <summary>
    /// 先於轉送標頭、靜態檔案和認證執行。未知路徑與所有 HTTP 方法一律計入配額。
    /// </summary>
    public static IApplicationBuilder UsePortfolioTraffic(this IApplicationBuilder app)
    {
        var limits = app.ApplicationServices.GetRequiredService<PortfolioTrafficLimits>();
        return app.Use(limits.InvokeAsync);
    }

    /// <summary>
    /// 放在授權之後，避免未登入的請求占用交易清單的下載額度。
    /// </summary>
    public static IApplicationBuilder UsePortfolioApiDownloads(this IApplicationBuilder app)
    {
        var limits = app.ApplicationServices.GetRequiredService<PortfolioTrafficLimits>();
        return app.Use(limits.ChargeApiAsync);
    }
}

/// <summary>
/// 一般流量涵蓋同頁載入的多個資源。登入另限高成本的密碼驗證，健康檢查保留少量獨立容量。
/// </summary>
internal class PortfolioTrafficLimits : IDisposable
{
    private const int MiB = 1024 * 1024;
    private const int TradeListBytes = 128 * 1024;
    private readonly bool _onFly;
    private readonly IFileProvider _files;
    private readonly long _indexSize;
    private readonly Budget _requests = new(perClient: 180, total: 600, concurrent: 24);
    private readonly Budget _login = new(perClient: 6, total: 24, concurrent: 2);
    private readonly Budget _health = new(perClient: 30, total: 90, concurrent: 2);
    private readonly Budget _trades = new(perClient: 20, total: 80, concurrent: 4);
    private readonly Budget _downloads = new(perClient: 16 * MiB, total: 64 * MiB);
    private readonly TokenBucketRateLimiter _transfer = new(new TokenBucketRateLimiterOptions
    {
        TokenLimit = 64 * MiB,
        TokensPerPeriod = 2 * MiB,
        ReplenishmentPeriod = TimeSpan.FromMinutes(5),
        AutoReplenishment = true,
        QueueLimit = 0,
    });

    /// <summary>
    /// 僅在 Fly 機器、且公開流量均經 Fly Proxy 的部署拓撲下使用 Fly-Client-IP。
    /// </summary>
    public PortfolioTrafficLimits(IConfiguration configuration, IWebHostEnvironment environment)
    {
        _onFly = string.IsNullOrWhiteSpace(configuration["FLY_APP_NAME"]) is false
            && string.IsNullOrWhiteSpace(configuration["FLY_MACHINE_ID"]) is false;
        _files = environment.WebRootFileProvider;
        _indexSize = Math.Max(0, _files.GetFileInfo("index.html").Length);
    }

    /// <summary>
    /// 先檢查登入額度，單一來源遭拒的重試不消耗全站共用的一般額度。
    /// </summary>
    public Task InvokeAsync(HttpContext context, RequestDelegate next)
    {
        var request = context.Request;
        var client = ClientBucket(context);
        if ((HttpMethods.IsGet(request.Method) || HttpMethods.IsHead(request.Method)) && request.Path == "/health")
        {
            return _health.RunAsync(client, context, next);
        }

        if (HttpMethods.IsPost(request.Method)
            && (request.Path == "/api/auth/login" || request.Path == "/api/auth/login/"))
        {
            return _login.RunAsync(client, context, ctx => _requests.RunAsync(client, ctx, next));
        }

        if (IsTradeList(request))
        {
            return _trades.RunAsync(client, context, ctx => _requests.RunAsync(client, ctx, next));
        }

        if (HttpMethods.IsGet(request.Method) && request.Path.StartsWithSegments("/api") is false)
        {
            return _requests.RunAsync(client, context, ctx => DownloadAsync(client, ctx, next));
        }

        return _requests.RunAsync(client, context, next);
    }

    /// <summary>
    /// 通過次數及並行限制後才向靜態檔提供者查詢大小，未命中時預留 SPA 首頁的流量。
    /// 壓縮、部分下載及快取驗證一律先按完整原檔計算。此額度不代表主機商的帳單上限。
    /// </summary>
    private Task DownloadAsync(int client, HttpContext context, RequestDelegate next)
    {
        var file = _files.GetFileInfo(context.Request.Path.Value ?? "/");
        var bytes = file.Exists && file.IsDirectory is false ? file.Length : _indexSize;
        return bytes > 0
            ? _downloads.RunAsync(client, context, ctx => TransferAsync(ctx, next, checked((int)bytes)), bytes)
            : next(context);
    }

    /// <summary>
    /// 依唯讀資料集的最大回應量預留傳輸額度，並在整合檢查中量測每個 API 的實際大小。
    /// </summary>
    public Task ChargeApiAsync(HttpContext context, RequestDelegate next)
    {
        var request = context.Request;
        if (!request.Path.StartsWithSegments("/api"))
        {
            return next(context);
        }

        var bytes = IsTradeList(request) ? TradeListBytes
            : request.Path.StartsWithSegments("/api/journal") ? 32 * 1024 : 8 * 1024;
        return TransferAsync(context, next, bytes);
    }

    private static bool IsTradeList(HttpRequest request)
        => HttpMethods.IsGet(request.Method) && (request.Path == "/api/trades" || request.Path == "/api/trades/");

    /// <summary>
    /// 靜態檔與 API 共用長期下載額度。讓初次載入有餘裕，連續下載則受補充速率限制。
    /// </summary>
    private async Task TransferAsync(HttpContext context, RequestDelegate next, int bytes)
    {
        using var transfer = _transfer.AttemptAcquire(bytes);
        if (transfer.IsAcquired is false)
        {
            Reject(context, transfer);
            return;
        }
        await next(context);
    }

    /// <summary>
    /// 超過配額僅回傳狀態碼與重試秒數，避免產生額外回應流量。
    /// </summary>
    private static void Reject(HttpContext context, RateLimitLease? lease)
    {
        var seconds = lease is null ? 60 : 1;
        if (lease is not null && lease.TryGetMetadata(MetadataName.RetryAfter, out var retry))
        {
            seconds = Math.Max(1, (int)Math.Ceiling(retry.TotalSeconds));
        }
        var response = context.Response;
        response.StatusCode = StatusCodes.Status429TooManyRequests;
        response.Headers.RetryAfter = seconds.ToString(CultureInfo.InvariantCulture);
        response.Headers.CacheControl = "no-store";
        response.ContentLength = 0;
    }

    /// <summary>
    /// 直接取連線位址。Fly 環境才接受單一合法的代理位址標頭，不讀取 X-Forwarded-For。
    /// IPv4 採完整位址，IPv6 同一 /64 共用額度。每種協定最多 4,096 個分區，
    /// 以小機率共用額度換取固定的記憶體上限，不保留實際 IP。
    /// </summary>
    private int ClientBucket(HttpContext context)
    {
        var address = context.Connection.RemoteIpAddress;
        if (_onFly && context.Request.Headers.TryGetValue("Fly-Client-IP", out var values)
            && values.Count == 1 && IPAddress.TryParse(values[0], out var forwarded))
        {
            address = forwarded;
        }
        if (address is null)
        {
            return -1;
        }
        if (address.IsIPv4MappedToIPv6)
        {
            address = address.MapToIPv4();
        }

        Span<byte> bytes = stackalloc byte[16];
        address.TryWriteBytes(bytes, out var length);
        var prefix = bytes[..Math.Min(length, 8)];
        // 同一網段最後一個位元組不同的來源分開計數，前綴使用程序隨機化的雜湊。
        var hash = new HashCode();
        hash.AddBytes(prefix[..^1]);
        var bucket = (hash.ToHashCode() ^ prefix[^1]) & 4095;
        return length == 4 ? bucket : bucket + 4096;
    }

    /// <summary>
    /// 服務關閉時一併釋放所有分區與補充計時器。
    /// </summary>
    public void Dispose()
    {
        _requests.Dispose();
        _login.Dispose();
        _health.Dispose();
        _trades.Dispose();
        _downloads.Dispose();
        _transfer.Dispose();
    }

    /// <summary>
    /// 依來源及全站限制每分鐘次數或位元組，另外可限制處理中的請求數，不排隊。
    /// </summary>
    private class Budget : IDisposable
    {
        private readonly PartitionedRateLimiter<int> _clients;
        private readonly FixedWindowRateLimiter _total;
        private readonly ConcurrencyLimiter? _concurrent;
        private readonly int _perClient;

        /// <summary>
        /// 下載量沿用一般請求占用的並行名額，無須再占一份。
        /// </summary>
        public Budget(int perClient, int total, int? concurrent = null)
        {
            _perClient = perClient;
            var window = TimeSpan.FromMinutes(1);
            var clientOptions = new FixedWindowRateLimiterOptions
            {
                Window = window, PermitLimit = perClient, QueueLimit = 0, AutoReplenishment = false,
            };
            _clients = PartitionedRateLimiter.Create<int, int>(key =>
                RateLimitPartition.GetFixedWindowLimiter(key, _ => clientOptions));
            _total = new FixedWindowRateLimiter(new FixedWindowRateLimiterOptions
            {
                Window = window, PermitLimit = total, QueueLimit = 0,
            });
            if (concurrent.HasValue)
            {
                _concurrent = new ConcurrencyLimiter(new ConcurrencyLimiterOptions
                {
                    PermitLimit = concurrent.Value, QueueLimit = 0,
                });
            }
        }

        /// <summary>
        /// 先檢查每個來源，再計入共用額度。下游完成、取消或丟出例外都會釋放並行名額。
        /// </summary>
        public async Task RunAsync(int client, HttpContext context, RequestDelegate next, long cost = 1)
        {
            if (cost > _perClient)
            {
                Reject(context, null);
                return;
            }

            using var individual = _clients.AttemptAcquire(client, (int)cost);
            if (individual.IsAcquired is false)
            {
                Reject(context, individual);
                return;
            }

            using var shared = _total.AttemptAcquire((int)cost);
            if (shared.IsAcquired is false)
            {
                Reject(context, shared);
                return;
            }

            using var active = _concurrent?.AttemptAcquire();
            if (active is { IsAcquired: false })
            {
                Reject(context, active);
                return;
            }

            await next(context);
        }

        /// <summary>
        /// 釋放此額度的所有計時器與分區。
        /// </summary>
        public void Dispose()
        {
            _clients.Dispose();
            _total.Dispose();
            _concurrent?.Dispose();
        }
    }
}
