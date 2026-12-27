using System.Globalization;
using Microsoft.AspNetCore.Http.Features;

namespace Chi.TradeLog.Api.Portfolio;

/// <summary>
/// 在驗證權杖和模型繫結之前擋下超出展示範圍的請求。所有頁面與 API 同源。
/// </summary>
internal static class PortfolioRequests
{
    public const int MaxBodyBytes = 1024;

    public static async Task CheckAsync(HttpContext context, RequestDelegate next)
    {
        var request = context.Request;
        var path = request.Path;
        var api = path.StartsWithSegments("/api");
        var login = path == "/api/auth/login" || path == "/api/auth/login/";
        var refresh = path == "/api/auth/refresh" || path == "/api/auth/refresh/";
        var canHaveBody = context.Features.Get<IHttpRequestBodyDetectionFeature>()?.CanHaveBody == true;

        if (api)
        {
            context.Response.Headers.CacheControl = "no-store";
        }

        if (HttpMethods.IsPost(request.Method) && (login || refresh))
        {
            if (!SameOrigin(request))
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return;
            }
            if (request.ContentLength > MaxBodyBytes)
            {
                context.Response.StatusCode = StatusCodes.Status413PayloadTooLarge;
                return;
            }
            if (login && !request.HasJsonContentType())
            {
                context.Response.StatusCode = StatusCodes.Status415UnsupportedMediaType;
                return;
            }
        }
        else if (!HttpMethods.IsGet(request.Method) && !HttpMethods.IsHead(request.Method))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
        else if (canHaveBody)
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }

        if (path.StartsWithSegments("/day", out var day) && !IsDay(day))
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return;
        }
        if (api && !ValidQuery(request))
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }
        if (path.StartsWithSegments("/api/journal/daily", out var tail)
            && tail.HasValue && tail != "/" && !IsDay(tail))
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }

        await next(context);
    }

    private static bool SameOrigin(HttpRequest request)
    {
        var site = request.Headers["Sec-Fetch-Site"];
        if (site.Count > 0 && site is not ["same-origin" or "none"])
        {
            return false;
        }

        var origin = request.Headers.Origin;
        if (origin.Count == 0)
        {
            return true;
        }

        if (origin.Count != 1 || !request.Host.HasValue)
        {
            return false;
        }

        // Fly Proxy 在外部終止 TLS，內部只走 HTTP。比對時不採用用戶自帶的轉送標頭。
        var host = request.Host.ToUriComponent();
        if (string.Equals(origin[0], "https://" + host, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }
        if (Environment.GetEnvironmentVariable("FLY_MACHINE_ID") is not null)
        {
            return false;
        }

        // 本機預覽代理可能重寫 Host，只接受啟動器指定的單一 HTTPS 來源。
        var preview = Environment.GetEnvironmentVariable("KEEL_PREVIEW_HOST");
        return (!request.IsHttps && string.Equals(origin[0], "http://" + host, StringComparison.OrdinalIgnoreCase))
            || (!string.IsNullOrWhiteSpace(preview) && string.Equals(origin[0], "https://" + preview, StringComparison.OrdinalIgnoreCase));
    }

    private static bool ValidQuery(HttpRequest request)
    {
        if (!request.QueryString.HasValue)
        {
            return true;
        }

        var path = request.Path;
        if (!(path == "/api/trades" || path == "/api/trades/"
              || path == "/api/journal/text/trades" || path == "/api/journal/text/trades/"))
        {
            return false;
        }

        return request.Query.Count == 1
            && request.Query.TryGetValue("accountIds", out var ids)
            && ids.Count is 1 or 2
            && ids.All(id => id is "demo-atlas" or "demo-orbit");
    }

    private static bool IsDay(PathString tail)
        => DateOnly.TryParseExact(tail.Value?.Trim('/'), "yyyy-MM-dd",
            CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
}
