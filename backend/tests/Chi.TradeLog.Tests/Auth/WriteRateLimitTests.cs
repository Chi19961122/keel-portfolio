using System.Net;
using System.Net.Http.Json;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Tests.TestAuth;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Chi.TradeLog.Tests.Auth;

/// <summary>
/// 已認證使用者的寫入配額（每使用者每分鐘 300 次）。
/// <para>
/// 每個測試各自建立 factory：限流器狀態存在應用程式實例內，共用 factory 會讓
/// 前一個測試耗掉的額度污染後一個測試。
/// </para>
/// </summary>
public class WriteRateLimitTests
{
    /// <summary>
    /// 與 <c>Program.cs</c> 的設定一致；不從產品程式碼讀取是刻意的——
    /// 若有人改了額度，這裡會紅，強迫他確認改動是有意的。
    /// </summary>
    private const int WriteLimitPerMinute = 300;

    [Fact]
    public async Task AllowsWritesUpToLimit_ThenReturns429()
    {
        using var factory = new RateLimitApiFactory();
        var client = factory.CreateClient();

        // 額度內全部放行。
        for (var i = 0; i < WriteLimitPerMinute; i++)
        {
            var allowed = await WriteAsync(client, userId: 1);
            allowed.StatusCode.Should().NotBe(
                HttpStatusCode.TooManyRequests, "第 {0} 次寫入仍在額度內", i + 1);
        }

        // 超過額度即 429。
        var rejected = await WriteAsync(client, userId: 1);
        rejected.StatusCode.Should().Be(HttpStatusCode.TooManyRequests);
    }

    /// <summary>
    /// 429 必須說得出「等多久」。少了這個，前端只能顯示泛泛的「儲存失敗」，
    /// 使用者不知道再等一下就好。
    /// </summary>
    [Fact]
    public async Task Rejection_CarriesRetryAfterAndReadableMessage()
    {
        using var factory = new RateLimitApiFactory();
        var client = factory.CreateClient();

        for (var i = 0; i < WriteLimitPerMinute; i++)
        {
            await WriteAsync(client, userId: 2);
        }
        var rejected = await WriteAsync(client, userId: 2);

        rejected.StatusCode.Should().Be(HttpStatusCode.TooManyRequests);
        rejected.Headers.Should().ContainKey("Retry-After");

        var body = await rejected.Content.ReadAsStringAsync();
        body.Should().Contain("操作過於頻繁");
        body.Should().Contain("秒後再試", "訊息要讓使用者知道是暫時的、等一下就好");
    }

    /// <summary>
    /// 配額必須**依使用者**分區：一位使用者用完額度不得影響另一位。
    /// 刻意在同一個應用程式實例內切換身分——換 factory 等於換一個全新的限流器，
    /// 那樣即使完全沒有分區也會通過，證明不了任何事。
    /// </summary>
    [Fact]
    public async Task QuotaIsPartitionedPerUser()
    {
        using var factory = new RateLimitApiFactory();
        var client = factory.CreateClient();

        for (var i = 0; i < WriteLimitPerMinute; i++)
        {
            await WriteAsync(client, userId: 10);
        }
        (await WriteAsync(client, userId: 10)).StatusCode
            .Should().Be(HttpStatusCode.TooManyRequests, "使用者 10 已用完額度");

        // 另一位使用者完全不受影響。
        (await WriteAsync(client, userId: 11)).StatusCode
            .Should().NotBe(HttpStatusCode.TooManyRequests, "使用者 11 的額度與使用者 10 無關");
    }

    /// <summary>
    /// 讀取不計入配額：瀏覽、切帳戶、圖表都會打大量 GET，
    /// 計入的話正常使用會被自己的瀏覽行為擋掉。
    /// </summary>
    [Fact]
    public async Task ReadsDoNotConsumeQuota()
    {
        using var factory = new RateLimitApiFactory();
        var client = factory.CreateClient();

        for (var i = 0; i < WriteLimitPerMinute + 50; i++)
        {
            var request = new HttpRequestMessage(HttpMethod.Get, "/api/settings");
            request.Headers.Add(HeaderUserTestAuthHandler.UserHeader, "20");
            var read = await client.SendAsync(request);
            read.StatusCode.Should().NotBe(HttpStatusCode.TooManyRequests);
        }

        // 讀取用掉 350 次之後，寫入額度仍然完整。
        (await WriteAsync(client, userId: 20)).StatusCode
            .Should().NotBe(HttpStatusCode.TooManyRequests);
    }

    /// <summary>
    /// <b>ordering 變更的回歸測試</b>：per-user 配額需要 <c>UseRateLimiter</c> 移到
    /// <c>UseAuthentication</c> 之後（否則拿不到身分）。這個搬移不得破壞既有的
    /// 匿名端點 IP 節流——那是暴力登入與帳號列舉的主要防線。
    /// </summary>
    [Fact]
    public async Task AnonymousAuthEndpoint_StillRateLimitedByIp()
    {
        using var factory = new RateLimitApiFactory();
        var client = factory.CreateClient();

        // "auth" policy 為每 IP 每分鐘 10 次；用空白帳密讓驗證在觸及資料庫前就失敗。
        HttpResponseMessage? last = null;
        for (var i = 0; i < 12; i++)
        {
            last = await client.PostAsJsonAsync("/api/auth/login", new { email = string.Empty, password = string.Empty });
        }

        last!.StatusCode.Should().Be(
            HttpStatusCode.TooManyRequests,
            "匿名登入端點的 IP 節流必須在 UseRateLimiter 移到認證之後仍然有效");
    }

    private static Task<HttpResponseMessage> WriteAsync(HttpClient client, long userId)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, "/api/settings/discipline")
        {
            Content = JsonContent.Create(new { rules = "[]" }),
        };
        request.Headers.Add(HeaderUserTestAuthHandler.UserHeader, userId.ToString());
        return client.SendAsync(request);
    }

    /// <summary>
    /// 以標頭指定身分的 factory，資料層用替身。
    /// </summary>
    public class RateLimitApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<ISettingsRepository>();
                services.AddScoped<ISettingsRepository, StubSettingsRepository>();

                services
                    .AddAuthentication(HeaderUserTestAuthHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, HeaderUserTestAuthHandler>(
                        HeaderUserTestAuthHandler.SchemeName, _ => { });
            });
        }
    }
}
