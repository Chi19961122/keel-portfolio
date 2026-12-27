using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Auth;

/// <summary>
/// 部署相關端點測試：自助註冊開關（Auth:RegistrationEnabled）與 health check。
/// </summary>
public class DeploymentEndpointTests :
    IClassFixture<DeploymentEndpointTests.RegistrationDisabledApiFactory>
{
    private readonly RegistrationDisabledApiFactory _registrationDisabledFactory;

    public DeploymentEndpointTests(RegistrationDisabledApiFactory registrationDisabledFactory)
    {
        _registrationDisabledFactory = registrationDisabledFactory;
    }

    [Fact]
    public async Task Register_WhenRegistrationDisabled_Returns403()
    {
        var client = _registrationDisabledFactory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/auth/register", new
        {
            email = "someone@example.com",
            password = "S0me-strong-password!",
            displayName = "Someone",
        });

        // 開關關閉時必須在驗證與資料庫存取之前就擋下（回 403，不建立帳號）。
        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Health_ReturnsOk()
    {
        var client = _registrationDisabledFactory.CreateClient();

        var response = await client.GetAsync("/health");

        // Fly.io http_service checks 走 /health，須匿名可達且回 200。
        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    /// <summary>
    /// CSP 必須真的出現在回應上（設定寫了不等於送得出去）。
    /// </summary>
    [Fact]
    public async Task Response_CarriesContentSecurityPolicy()
    {
        var client = _registrationDisabledFactory.CreateClient();

        var response = await client.GetAsync("/health");

        response.Headers.TryGetValues("Content-Security-Policy", out var values).Should().BeTrue();
        var policy = string.Join(string.Empty, values!);

        // 這兩條缺一不可，而且**症狀都是使用者內容消失**，不是報錯：
        // 少了 data: 全站既有日記截圖不顯示；少了 blob: 貼上截圖會靜默失敗。
        policy.Should().Contain("img-src 'self' data: blob:");

        // 開了 unsafe-inline 等於把 notes 消毒想擋的 XSS 防線整條拆掉。
        policy.Should().Contain("script-src 'self'");
        policy.Should().NotContain("unsafe-inline");
        policy.Should().NotContain("unsafe-eval");

        policy.Should().Contain("object-src 'none'");
        policy.Should().Contain("frame-ancestors 'none'");
        policy.Should().Contain("base-uri 'self'");
    }

    /// <summary>
    /// 代理標頭信任邊界（#23）：<c>ForwardLimit</c> 必須維持 1。
    /// <para>
    /// 背景：<c>KnownIPNetworks</c> 與 <c>KnownProxies</c> 已被清空（Fly 內部 proxy IP 不固定），
    /// 等於關掉已知代理檢查，任何人都能自帶 <c>X-Forwarded-For</c>。此時擋住偽造值的就只剩
    /// <c>ForwardLimit = 1</c>——只採信最右側一筆，也就是直連上游（正式環境為 Fly 邊緣）附加的值。
    /// </para>
    /// <para>
    /// 為何值得用測試釘住：rate limiter 以還原後的 <c>RemoteIpAddress</c> 分區，一旦這個上限被調高，
    /// 攻擊者就能每次請求換一個偽造 IP、讓每次登入嘗試落在不同限流桶，等於繞過登入速率限制。
    /// 這是設定值的回歸測試，不是行為測試——真正的端到端驗證需要在 Fly 邊緣後方進行。
    /// </para>
    /// </summary>
    [Fact]
    public void ForwardedHeaders_ForwardLimitStaysOne()
    {
        var options = _registrationDisabledFactory.Services
            .GetRequiredService<IOptions<ForwardedHeadersOptions>>().Value;

        options.ForwardLimit.Should().Be(
            1,
            "清空已知代理清單後，只採信 X-Forwarded-For 最右側一筆是唯一擋住偽造來源 IP 的機制；" +
            "調高會讓攻擊者得以輪換偽造 IP 繞過登入速率限制");
        options.ForwardedHeaders.Should().HaveFlag(ForwardedHeaders.XForwardedFor);
    }

    /// <summary>
    /// 關閉自助註冊的 factory：環境設為 Testing 以略過 migration；
    /// 註冊請求應在觸及任何 Repository 之前被擋下，因此不需替換資料層。
    /// </summary>
    public class RegistrationDisabledApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.UseSetting("Auth:RegistrationEnabled", "false");
        }
    }
}
