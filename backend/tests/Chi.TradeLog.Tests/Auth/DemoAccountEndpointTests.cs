using System.Net;
using System.Net.Http.Json;
using Chi.TradeLog.Repositories.Instruments;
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
/// 示範帳號唯讀展示模式的**端到端**驗證。
/// <para>
/// 與 <see cref="DemoAccountWriteFilterTests"/> 的分工：那邊測 filter 類別本身的行為，
/// 這邊測 <b>filter 真的被掛進管線</b>——只測前者的話，有人把全域註冊拿掉仍會全綠。
/// </para>
/// </summary>
public class DemoAccountEndpointTests : IClassFixture<DemoAccountEndpointTests.DemoApiFactory>
{
    private readonly DemoApiFactory _factory;

    public DemoAccountEndpointTests(DemoApiFactory factory)
    {
        _factory = factory;
    }

    /// <summary>
    /// 使用展示身分對測試主機的各類寫入端點發出請求都應收到 403。
    /// </summary>
    [Fact]
    public async Task CreateTrade_IsForbidden_ForDemoAccount()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/trades", new
        {
            accountId = "a1",
            sym = "MNQ",
            side = "Long",
            entry = 100.0,
            exit = 110.0,
            qty = 1,
            date = "2026-07-05",
        });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // 確認 403 真的來自唯讀展示模式，而不是別的授權失敗剛好也回 403——
        // 只斷言狀態碼會讓「其他原因的 403」看起來像測試通過。
        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain("唯讀展示模式");
    }

    /// <summary>
    /// T7：編輯交易（含把交易搬到別的帳戶）同樣是寫入，示範帳號一律 403。
    /// <para>
    /// 403 必須在進入 controller 之前就發生——若示範帳號能改帳戶，展示資料會被訪客搬走，
    /// 而 Migration 0019 的 <c>Down()</c> 擲 <c>NotSupportedException</c>，救不回來。
    /// </para>
    /// </summary>
    [Fact]
    public async Task UpdateTrade_IsForbidden_ForDemoAccount()
    {
        var client = _factory.CreateClient();

        var response = await client.PutAsJsonAsync("/api/trades/1", new
        {
            accountId = "a2",
            sym = "MNQ",
            side = "Long",
            entry = 100.0,
            exit = 110.0,
            qty = 1,
            date = "2026-07-05",
        });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // 確認 403 真的來自唯讀展示模式，而不是別的授權失敗剛好也回 403。
        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain("唯讀展示模式");
    }

    [Fact]
    public async Task DeleteTrade_IsForbidden_ForDemoAccount()
    {
        var client = _factory.CreateClient();

        var response = await client.DeleteAsync("/api/trades/1");

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    /// <summary>
    /// 逐筆交易筆記的新寫入端點同樣被全域 filter 擋下（計畫 F7）——驗證「新端點自動被涵蓋」這件事
    /// 真的成立，而不是靠推論。訊息須來自唯讀展示模式，而不是其他原因的 403。
    /// </summary>
    [Fact]
    public async Task SaveTradeJournal_IsForbidden_ForDemoAccount()
    {
        var client = _factory.CreateClient();

        var response = await client.PutAsJsonAsync("/api/journal/trades/1", new
        {
            notes = "<p>x</p>",
            emotions = Array.Empty<string>(),
            mistakes = Array.Empty<object>(),
        });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain("唯讀展示模式");
    }

    [Fact]
    public async Task DeleteAccount_IsForbidden_ForDemoAccount()
    {
        var client = _factory.CreateClient();

        var response = await client.DeleteAsync("/api/settings/accounts/a1");

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    /// <summary>
    /// 唯讀展示模式的重點是「仍然看得到全部資料」——擋寫不能連帶把瀏覽擋掉。
    /// </summary>
    [Fact]
    public async Task Reads_StillWork_ForDemoAccount()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/settings");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    /// <summary>
    /// 權杖換發是 POST 但已明確豁免：擋掉的話示範工作階段會在權杖到期後直接死掉，
    /// 訪客看到的是無預警登出。這裡只斷言「沒有被 filter 擋成 403」——
    /// 是否 200 取決於 IUserRepository，那不是本測試的主題。
    /// </summary>
    [Fact]
    public async Task Refresh_IsNotBlocked_ForDemoAccount()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsync("/api/auth/refresh", content: null);

        response.StatusCode.Should().NotBe(HttpStatusCode.Forbidden);
    }

    /// <summary>
    /// 示範帳號不能建立 MCP 金鑰：否則可繞過網頁的唯讀模式，用 AI 工具寫入展示資料。
    /// </summary>
    [Fact]
    public async Task CreateApiToken_IsForbidden_ForDemoAccount()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/settings/api-tokens", new { name = "demo" });

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await response.Content.ReadAsStringAsync()).Should().Contain("唯讀展示模式");
    }

    /// <summary>
    /// 以示範帳號身分認證的 factory：資料層全部替身，避免依賴真實資料庫。
    /// </summary>
    public class DemoApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(services =>
            {
                // 寫入端點的 403 由 authorization filter 在進入 controller 之前就決定，
                // 因此不需要替換 ITradeRepository；讀取測試走 settings，用共用的 Stub。
                services.RemoveAll<ISettingsRepository>();
                services.AddScoped<ISettingsRepository, StubSettingsRepository>();
                services.RemoveAll<IInstrumentRepository>();
                services.AddScoped<IInstrumentRepository, StubInstrumentRepository>();

                services
                    .AddAuthentication(DemoTestAuthHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, DemoTestAuthHandler>(
                        DemoTestAuthHandler.SchemeName, _ => { });
            });
        }
    }
}
