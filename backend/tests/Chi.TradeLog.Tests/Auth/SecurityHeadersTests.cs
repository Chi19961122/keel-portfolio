using Chi.TradeLog.Api.Middleware;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Auth;

/// <summary>
/// 安全標頭的完整集合守衛。
/// <para>
/// <b>這組測試存在的原因</b>：先前只實作了 CSP 一個標頭，票面要求的六個裡有五個從未實作，
/// 而「有一個叫 ContentSecurityPolicyMiddleware 的檔案存在」讓所有人（含驗收者）以為做完了。
/// 只斷言 CSP 的測試不會抓到這種「做了一半」——所以這裡斷言的是**完整集合**，少一個就紅。
/// </para>
/// <para>
/// ⚠️ <b>涵蓋範圍僅限後端管線</b>。安全標頭有兩份設定：本後端（Fly 上兼服前端）與
/// <c>frontend/nginx.conf</c>（本機 compose 的 :8080 前端）。**本測試完全看不到 nginx 那一份**，
/// 它漂移時這裡不會有任何反應——而 nginx 恰好是「本機好好的、上 fly 才爆」裡比較不會被發現的一側。
/// </para>
/// <para>
/// 因此：<b>本測試綠 ≠ 兩邊一致</b>。在「CI 起 compose 後 curl」落地之前，確認兩邊一致的唯一方式
/// 是人工 curl（見 RUNBOOK）。**刻意不寫「解析 nginx.conf 比對字串」的測試**——那證不了
/// nginx 真的送出（<c>always</c>、<c>add_header</c> 繼承、設定能否載入都測不到），
/// 卻會讓人以為 nginx 已被涵蓋，比沒有守衛更危險。
/// </para>
/// </summary>
public class SecurityHeadersTests : IClassFixture<SecurityHeadersTests.SecurityHeadersApiFactory>
{
    /// <summary>
    /// 每個回應都必須帶的安全標頭（HSTS 另外測，因為它只在 HTTPS 送出）。
    /// <b>新增標頭時請一併加進這裡</b>，這份清單就是驗收標準本身。
    /// </summary>
    private static readonly string[] RequiredHeaders =
    [
        "Content-Security-Policy",
        "X-Content-Type-Options",
        "X-Frame-Options",
        "Referrer-Policy",
        "Permissions-Policy",
    ];

    private readonly SecurityHeadersApiFactory _factory;

    public SecurityHeadersTests(SecurityHeadersApiFactory factory)
    {
        _factory = factory;
    }

    /// <summary>
    /// 完整集合：**全部**必要標頭都要在，少一個就列出缺了哪些。
    /// </summary>
    [Fact]
    public async Task Response_CarriesAllRequiredSecurityHeaders()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/health");

        var missing = RequiredHeaders
            .Where(header => response.Headers.Contains(header) is false
                             && response.Content.Headers.Contains(header) is false)
            .ToArray();

        missing.Should().BeEmpty(
            "安全標頭必須整組下發；缺少的是：{0}", string.Join("、", missing));
    }

    /// <summary>
    /// 只在 HTTPS 送出、因此不列入必要集合、但仍屬預期之內的標頭。
    /// </summary>
    private static readonly string[] ConditionalSecurityHeaders = ["Strict-Transport-Security"];

    /// <summary>
    /// 與安全無關的基礎設施標頭（框架／內容協商產生）。
    /// </summary>
    private static readonly string[] KnownNonSecurityHeaders =
    [
        "Cache-Control", "Pragma", "Expires", "Content-Type", "Content-Length",
        "Transfer-Encoding", "Date", "Server", "WWW-Authenticate", "Location",
        "Retry-After", "Allow", "Vary", "Accept-Ranges", "ETag", "Last-Modified",
    ];

    /// <summary>
    /// <b>反向守衛</b>：不得出現任何未列管的標頭。
    /// <para>
    /// 「必要標頭都在」只擋得住**少做**；<b>多做同樣危險</b>——例如有人加了
    /// <c>X-XSS-Protection: 1; mode=block</c>（現代瀏覽器已移除該功能，且該值在舊版 Edge 上
    /// 反而可被用來製造漏洞）或 <c>Access-Control-Allow-Origin: *</c>，
    /// 那不是多一層防護，是多一個沒人審過的標頭。
    /// </para>
    /// <para>
    /// 因此這裡斷言的是**精確集合**：任何新標頭（不論好壞）都會讓這條紅，強迫有人看過再決定
    /// 要納入必要集合、還是列為基礎設施標頭。
    /// </para>
    /// </summary>
    [Theory]
    [InlineData("/health")]
    [InlineData("/api/does-not-exist")]
    public async Task Response_CarriesNoUnreviewedHeaders(string path)
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync(path);

        var expected = RequiredHeaders
            .Concat(ConditionalSecurityHeaders)
            .Concat(KnownNonSecurityHeaders)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var actual = response.Headers.Select(h => h.Key)
            .Concat(response.Content.Headers.Select(h => h.Key));

        var unreviewed = actual.Where(name => expected.Contains(name) is false).ToArray();

        unreviewed.Should().BeEmpty(
            "出現未列管的回應標頭：{0}。若那是刻意新增的安全標頭，請加進 RequiredHeaders "
            + "並補上它的值斷言；若只是基礎設施標頭，請加進 KnownNonSecurityHeaders。"
            + "**不要為了讓測試變綠而直接塞進允許清單**——這條測試存在的目的就是強迫有人看過。",
            string.Join("、", unreviewed));
    }

    [Theory]
    [InlineData("X-Content-Type-Options", "nosniff")]
    [InlineData("X-Frame-Options", "DENY")]
    [InlineData("Referrer-Policy", "strict-origin-when-cross-origin")]
    public async Task Header_HasExpectedValue(string header, string expected)
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/health");

        response.Headers.GetValues(header).Should().ContainSingle().Which.Should().Be(expected);
    }

    /// <summary>
    /// Permissions-Policy 必須真的關閉這些能力（空的 allowlist）。
    /// </summary>
    [Theory]
    [InlineData("camera=()")]
    [InlineData("microphone=()")]
    [InlineData("geolocation=()")]
    [InlineData("payment=()")]
    public async Task PermissionsPolicy_DisablesCapability(string directive)
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/health");

        response.Headers.GetValues("Permissions-Policy").Single().Should().Contain(directive);
    }

    /// <summary>
    /// CSP 的關鍵指令。
    /// （<c>DeploymentEndpointTests</c> 另有一條較早的 CSP 測試，兩者重複但無害，
    /// 刻意不動既有測試以免做無關改動。）
    /// </summary>
    [Fact]
    public async Task ContentSecurityPolicy_KeepsCriticalDirectives()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/health");
        var policy = string.Join(string.Empty, response.Headers.GetValues("Content-Security-Policy"));

        // 這兩條缺一不可，且症狀都是使用者內容消失而非報錯。
        policy.Should().Contain("img-src 'self' data: blob:");
        policy.Should().Contain("script-src 'self'");
        policy.Should().NotContain("unsafe-inline");
        policy.Should().NotContain("unsafe-eval");
        policy.Should().Contain("frame-ancestors 'none'");
    }

    /// <summary>
    /// HSTS 在正式環境的 HTTPS 請求上必須出現，且**不得含 preload**
    /// （preload 進入瀏覽器內建清單後移除要走申請流程並等數個月）。
    /// <para>
    /// 這三條走 middleware 單元測試而非 WebApplicationFactory：非 Testing 環境會在啟動時
    /// 跑 migration 而需要真實資料庫，跟本測試要驗的東西無關。
    /// </para>
    /// </summary>
    [Fact]
    public async Task Hsts_IsSentOverHttps_InProduction_WithoutPreload()
    {
        var headers = await InvokeMiddlewareAsync(isDevelopment: false, isHttps: true);

        headers.Should().ContainKey(
            "Strict-Transport-Security",
            "正式環境的 HTTPS 回應必須帶 HSTS；fly.toml 的 force_https 只是邊緣 301，"
            + "沒有 HSTS 時瀏覽器每次仍會先送一次明文請求才被轉走");

        var hsts = headers["Strict-Transport-Security"].ToString();
        hsts.Should().Contain("max-age=31536000");
        hsts.Should().Contain("includeSubDomains");
        hsts.Should().NotContain("preload", "preload 難以撤銷，刻意不加");
    }

    /// <summary>
    /// 純 HTTP 回應不送 HSTS（瀏覽器本來就會忽略）。
    /// </summary>
    [Fact]
    public async Task Hsts_IsNotSent_OverPlainHttp()
    {
        var headers = await InvokeMiddlewareAsync(isDevelopment: false, isHttps: false);

        headers.Should().NotContainKey("Strict-Transport-Security");
    }

    /// <summary>
    /// 開發環境不得送 HSTS：帶 includeSubDomains 的 HSTS 會被瀏覽器記在 localhost 上，
    /// 連帶影響開發者其他跑在 localhost 子網域的專案，且難以清除。
    /// </summary>
    [Fact]
    public async Task Hsts_IsNotSent_InDevelopment()
    {
        var headers = await InvokeMiddlewareAsync(isDevelopment: true, isHttps: true);

        headers.Should().NotContainKey("Strict-Transport-Security");
    }

    /// <summary>
    /// 直接執行 middleware 並回傳寫入的回應標頭。
    /// </summary>
    private static async Task<IHeaderDictionary> InvokeMiddlewareAsync(bool isDevelopment, bool isHttps)
    {
        var context = new DefaultHttpContext();
        context.Request.Scheme = isHttps ? "https" : "http";

        // DefaultHttpContext 預設的 response feature 不會執行 OnStarting 回呼，
        // 換成會保存回呼的替身，測試再自行觸發。
        var responseFeature = new CapturingResponseFeature();
        context.Features.Set<IHttpResponseFeature>(responseFeature);

        var middleware = new SecurityHeadersMiddleware(
            _ => Task.CompletedTask,
            Options.Create(new SecurityHeaderOptions()),
            new FakeHostEnvironment(isDevelopment));

        await middleware.InvokeAsync(context);
        await responseFeature.FireOnStartingAsync();

        return responseFeature.Headers;
    }

    /// <summary>
    /// 保存並可手動觸發 <c>OnStarting</c> 回呼的回應 feature 替身。
    /// </summary>
    private class CapturingResponseFeature : IHttpResponseFeature
    {
        private readonly List<(Func<object, Task> Callback, object State)> _callbacks = [];

        public int StatusCode { get; set; } = 200;

        public string? ReasonPhrase { get; set; }

        public IHeaderDictionary Headers { get; set; } = new HeaderDictionary();

        public Stream Body { get; set; } = Stream.Null;

        public bool HasStarted { get; private set; }

        public void OnStarting(Func<object, Task> callback, object state)
            => _callbacks.Add((callback, state));

        public void OnCompleted(Func<object, Task> callback, object state)
        {
        }

        public async Task FireOnStartingAsync()
        {
            HasStarted = true;
            foreach (var (callback, state) in _callbacks)
            {
                await callback(state);
            }
        }
    }

    /// <summary>
    /// 可指定環境名稱的 <see cref="IHostEnvironment"/> 替身。
    /// </summary>
    private class FakeHostEnvironment : IHostEnvironment
    {
        public FakeHostEnvironment(bool isDevelopment)
            => EnvironmentName = isDevelopment ? Environments.Development : Environments.Production;

        public string EnvironmentName { get; set; }

        public string ApplicationName { get; set; } = "Chi.TradeLog.Tests";

        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;

        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }

    /// <summary>
    /// 安全標頭必須涵蓋所有回應，包含 API 與錯誤回應——只在首頁下發等於大部分回應沒有防護。
    /// </summary>
    [Theory]
    [InlineData("/health")]
    [InlineData("/api/settings")]
    [InlineData("/api/does-not-exist")]
    public async Task Headers_CoverAllResponses(string path)
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync(path);

        response.Headers.Contains("X-Content-Type-Options").Should().BeTrue(
            "路徑 {0} 的回應也必須帶安全標頭（狀態碼 {1}）", path, response.StatusCode);
    }

    /// <summary>
    /// 測試用 factory（Testing 環境，資料層替身）。
    /// </summary>
    public class SecurityHeadersApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(ReplaceRepositories);
        }
    }

    private static void ReplaceRepositories(IServiceCollection services)
    {
        services.RemoveAll<ISettingsRepository>();
        services.AddScoped<ISettingsRepository, StubSettingsRepository>();
    }
}
