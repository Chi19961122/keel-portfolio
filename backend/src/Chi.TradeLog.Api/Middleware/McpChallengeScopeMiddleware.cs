using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Options;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Api.Middleware;

/// <summary>
/// 在 <c>/mcp</c> 的 401 挑戰補上 <c>scope</c> 參數（MCP 授權規格建議；Claude 依它決定要請求哪些權限）。
/// MCP SDK 的驗證處理器只寫 <c>resource_metadata</c>，所以在回應送出前補上。
/// </summary>
public class McpChallengeScopeMiddleware
{
    private readonly RequestDelegate _next;
    private readonly OAuthOptions _options;

    /// <summary>
    /// 建立 MCP 挑戰範圍 middleware。
    /// </summary>
    public McpChallengeScopeMiddleware(RequestDelegate next, IOptions<OAuthOptions> options)
    {
        _next = next;
        _options = options.Value;
    }

    /// <summary>
    /// 執行 middleware。
    /// </summary>
    public async Task InvokeAsync(HttpContext context)
    {
        if (_options.IsEnabled && context.Request.Path.StartsWithSegments(OAuthOptions.McpPath))
        {
            context.Response.OnStarting(() =>
            {
                AppendScope(context.Response);
                return Task.CompletedTask;
            });
        }

        await _next(context);
    }

    /// <summary>
    /// 401 且挑戰已帶 resource_metadata、尚未帶 scope 時，補上全部權限範圍。
    /// </summary>
    public static void AppendScope(HttpResponse response)
    {
        if (response.StatusCode != StatusCodes.Status401Unauthorized)
        {
            return;
        }

        var challenge = response.Headers.WWWAuthenticate.ToString();
        if (challenge.Contains("resource_metadata=", StringComparison.Ordinal) is false
            || challenge.Contains("scope=", StringComparison.Ordinal))
        {
            return;
        }

        response.Headers.WWWAuthenticate = $"{challenge}, scope=\"{OAuthScopes.AllAsString}\"";
    }
}
