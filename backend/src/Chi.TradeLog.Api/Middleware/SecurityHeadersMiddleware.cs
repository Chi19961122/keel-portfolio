using Chi.TradeLog.Common.Options;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Api.Middleware;

/// <summary>
/// 為所有回應加上安全標頭（CSP、HSTS、nosniff、X-Frame-Options、Referrer-Policy、Permissions-Policy）。
/// 網站和靜態資源共用同一條管線。Fly Proxy 終止 TLS，外部入口強制 HTTPS。
/// </summary>
public class SecurityHeadersMiddleware
{
    /// <summary>
    /// Content-Security-Policy 內容。每一條的理由都寫在下方註解——這份政策是前端實測出來的，
    /// 不是抄範本，放寬任何一條前請先確認它擋掉的是什麼。
    /// </summary>
    private const string ContentSecurityPolicy =
        // 預設收斂到同源，其餘指令逐項放寬。
        "default-src 'self'; " +
        // 前端 inline script 已外部化為 /theme-init.js，故不需要 'unsafe-inline'。
        // **絕對不要為了方便加回 'unsafe-inline'**——那等於把日記 notes 消毒想擋的
        // XSS 防線整條拆掉，CSP 就只剩裝飾。
        "script-src 'self'; " +
        // 不需要 'unsafe-inline'：CSP 只管 HTML 的 style 屬性與 <style> 元素，不管 CSSOM，
        // 而 React 的 style={{}} 與 Recharts 走的都是 CSSOM（前端實測確認）。
        "style-src 'self'; " +
        "font-src 'self'; " +
        // data: 是日記內嵌截圖（canvas 壓縮後的 base64 JPEG）的來源，缺了它全站既有截圖會消失；
        // blob: 是貼上時 URL.createObjectURL 量尺寸用的，缺了它貼圖會**靜默**失效。
        "img-src 'self' data: blob:; " +
        "connect-src 'self'; " +
        "object-src 'none'; " +
        "base-uri 'self'; " +
        "form-action 'self'; " +
        "frame-ancestors 'none'";

    /// <summary>
    /// HSTS 值：一年、涵蓋子網域。
    /// <para>
    /// <b>為什麼需要</b>：<c>fly.toml</c> 的 <c>force_https</c> 只是 Fly 邊緣的 301 轉址，
    /// 不等於 HSTS——沒有 HSTS 時瀏覽器每次仍會先送一次**明文**請求才被轉走，
    /// 那個 301 是唯一防線（可被中間人攔截）。有了 HSTS，瀏覽器會自己改用 https，不再送明文。
    /// </para>
    /// <para>
    /// <b>刻意不加 <c>preload</c></b>：那會進瀏覽器內建清單，移除要走申請流程且需等數個月；
    /// 對一個仍在演進的專案，風險與收益不對稱。
    /// </para>
    /// </summary>
    private const string StrictTransportSecurity = "max-age=31536000; includeSubDomains";

    /// <summary>
    /// Referrer-Policy：同源送完整路徑，跨源只送 origin，且降級（https→http）時不送。
    /// </summary>
    private const string ReferrerPolicy = "strict-origin-when-cross-origin";

    /// <summary>
    /// Permissions-Policy：本 app 不需要這些裝置能力，一律關閉（空的 allowlist 代表完全禁止）。
    /// </summary>
    private const string PermissionsPolicy =
        "camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=()";

    private readonly RequestDelegate _next;
    private readonly bool _cspReportOnly;
    private readonly bool _isDevelopment;

    /// <summary>
    /// 建立 middleware。
    /// </summary>
    public SecurityHeadersMiddleware(
        RequestDelegate next,
        IOptions<SecurityHeaderOptions> options,
        IHostEnvironment environment)
    {
        _next = next;
        _cspReportOnly = options.Value.CspReportOnly;
        _isDevelopment = environment.IsDevelopment();
    }

    /// <summary>
    /// 在回應開始送出前掛上全部安全標頭。
    /// </summary>
    public async Task InvokeAsync(HttpContext context)
    {
        var cspHeaderName = _cspReportOnly
            ? "Content-Security-Policy-Report-Only"
            : "Content-Security-Policy";

        // 用 OnStarting 而非直接設值：後續管線（靜態檔、例外處理）可能重置回應，
        // 在開始送出的當下才寫入才不會被洗掉。
        context.Response.OnStarting(() =>
        {
            var headers = context.Response.Headers;

            SetIfAbsent(headers, cspHeaderName, ContentSecurityPolicy);
            SetIfAbsent(headers, "X-Content-Type-Options", "nosniff");
            // CSP 的 frame-ancestors 'none' 已涵蓋現代瀏覽器；這條是舊瀏覽器的後備，成本極低。
            SetIfAbsent(headers, "X-Frame-Options", "DENY");
            SetIfAbsent(headers, "Referrer-Policy", ReferrerPolicy);
            SetIfAbsent(headers, "Permissions-Policy", PermissionsPolicy);

            // HSTS 只在 HTTPS 上送出（純 http 回應送了瀏覽器也會忽略），
            // 且**開發環境一律不送**：帶 includeSubDomains 的 HSTS 會被瀏覽器記在 localhost 上，
            // 連帶影響開發者其他跑在 localhost 子網域的專案，且難以清除。
            // Fly Proxy 在邊緣終止 TLS 並強制 HTTPS，網站不信任訪客提供的轉送標頭。
            if (_isDevelopment is false && (context.Request.IsHttps || Environment.GetEnvironmentVariable("FLY_MACHINE_ID") is not null))
            {
                SetIfAbsent(headers, "Strict-Transport-Security", StrictTransportSecurity);
            }

            return Task.CompletedTask;
        });

        await _next(context);
    }

    /// <summary>
    /// 標頭不存在時才寫入，避免與上游代理下發的同名標頭衝突成兩份。
    /// </summary>
    private static void SetIfAbsent(IHeaderDictionary headers, string name, string value)
    {
        if (headers.ContainsKey(name) is false)
        {
            headers[name] = value;
        }
    }
}
