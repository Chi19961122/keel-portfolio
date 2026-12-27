using System.Net;
using System.Net.Http.Json;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.AccountTransactions;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Repositories.Trades;
using Chi.TradeLog.Tests.TestAuth;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Chi.TradeLog.Tests.Settings;

public class SettingsAccountsEndpointTests : IClassFixture<SettingsAccountsEndpointTests.TestApiFactory>
{
    private readonly TestApiFactory _factory;

    public SettingsAccountsEndpointTests(TestApiFactory factory)
    {
        _factory = factory;
        _factory.Reset();
    }

    /// <summary>
    /// 手動標籤不可超過 PostgreSQL varchar(64)，字數按 Unicode 碼位計算。
    /// </summary>
    [Fact]
    public async Task TagCatalog_LengthLimitAndQueryDelete()
    {
        var client = _factory.CreateClient();
        var tag = string.Concat(Enumerable.Repeat("🐈", 64));
        var atLimit = await client.PostAsJsonAsync("/api/settings/tags", new { tag });
        atLimit.StatusCode.Should().Be(HttpStatusCode.NoContent);
        var overLimit = await client.PostAsJsonAsync("/api/settings/tags", new { tag = tag + "x" });
        overLimit.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        _factory.Settings.InsertedTags.Should().NotContain(tag + "x");

        var delete = await client.DeleteAsync("/api/settings/tags?name=a%2Fb%20%23one");
        delete.StatusCode.Should().Be(HttpStatusCode.NoContent);
        _factory.Settings.RemovedTags.Should().Contain("a/b #one");
        var legacy = await client.DeleteAsync("/api/settings/tags/old");
        legacy.StatusCode.Should().Be(HttpStatusCode.NoContent);
        _factory.Settings.RemovedTags.Should().Contain("old");
    }

    [Fact]
    public async Task CreateAccount_WithPropFirmFields_Returns201AndEchoesFields()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/settings/platforms/p1/accounts", new
        {
            name = "Apex 100K #1",
            planSize = 100000m,
            stage = "Funded",
            status = "Passed",
            openedOn = "2026-06-01",
        });

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var account = await response.Content.ReadFromJsonAsync<AccountViewModelResponse>();
        account!.Name.Should().Be("Apex 100K #1");
        account.PlanSize.Should().Be(100000m);
        account.Stage.Should().Be("Funded");
        account.Status.Should().Be("Passed");
        account.OpenedOn.Should().Be("2026-06-01");
    }

    [Fact]
    public async Task CreateAccount_WithNameOnly_UsesDefaults()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/settings/platforms/p1/accounts", new { name = "Topstep 50K" });

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var account = await response.Content.ReadFromJsonAsync<AccountViewModelResponse>();
        account!.Stage.Should().Be("Evaluation");
        account.Status.Should().Be("Active");
        account.PlanSize.Should().BeNull();
    }

    [Theory]
    [InlineData("Rejected", "Active")]   // stage 不在 allowlist
    [InlineData("Funded", "Exploded")]   // status 不在 allowlist
    public async Task CreateAccount_WithInvalidStageOrStatus_Returns400(string stage, string status)
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/settings/platforms/p1/accounts", new
        {
            name = "X",
            stage,
            status,
        });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task CreateAccount_WithNegativePlanSize_Returns400()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/settings/platforms/p1/accounts", new
        {
            name = "X",
            planSize = -1m,
        });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task CreateAccount_WithOverlongName_Returns400()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/settings/platforms/p1/accounts", new
        {
            name = new string('x', 129),
        });

        // 超長名稱在 API 層擋下，不讓 varchar(128) 的截斷／例外變成 500。
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task UpdateAccount_RoundTripsPropFirmFields()
    {
        var client = _factory.CreateClient();

        var response = await client.PutAsJsonAsync("/api/settings/accounts/a1", new
        {
            name = "Apex 150K",
            planSize = 150000m,
            stage = "Funded",
            status = "Blown",
            openedOn = "2026-07-01",
        });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var account = await response.Content.ReadFromJsonAsync<AccountViewModelResponse>();
        account!.Name.Should().Be("Apex 150K");
        account.PlanSize.Should().Be(150000m);
        account.Stage.Should().Be("Funded");
        account.Status.Should().Be("Blown");
        account.OpenedOn.Should().Be("2026-07-01");
    }

    [Fact]
    public async Task UpdateAccount_WithNameOnly_KeepsExistingFields()
    {
        var client = _factory.CreateClient();
        _factory.Settings.Account = new AccountDataModel
        {
            UserId = TestAuthHandler.TestUserId,
            Id = "a1",
            PlatformId = "p1",
            Name = "Old",
            PlanSize = 50000m,
            Stage = "Funded",
            Status = "Passed",
            OpenedOn = new DateOnly(2026, 5, 20),
        };

        // 既有前端只送 { name }（B2 不動前端）：舊契約必須維持可用且不洗掉既有欄位。
        var response = await client.PutAsJsonAsync("/api/settings/accounts/a1", new { name = "New" });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var account = await response.Content.ReadFromJsonAsync<AccountViewModelResponse>();
        account!.Name.Should().Be("New");
        account.PlanSize.Should().Be(50000m);
        account.Stage.Should().Be("Funded");
        account.Status.Should().Be("Passed");
    }

    /// <summary>
    /// 舊用戶端傳 null 仍保留值，只有明確清除才回到未設定狀態。
    /// </summary>
    [Fact]
    public async Task UpdateAccount_ClearsOnlyExplicitFields()
    {
        var client = _factory.CreateClient();
        _factory.Settings.Account!.PlanSize = 50000m;
        _factory.Settings.Account.OpenedOn = new DateOnly(2026, 5, 20);
        const string path = "/api/settings/accounts/a1";
        var unchanged = await client.PutAsJsonAsync(path, new { name = "New", planSize = (decimal?)null, openedOn = (string?)null });
        unchanged.StatusCode.Should().Be(HttpStatusCode.OK);
        var kept = await unchanged.Content.ReadFromJsonAsync<AccountViewModelResponse>();
        kept!.PlanSize.Should().Be(50000m);
        kept.OpenedOn.Should().Be("2026-05-20");
        var response = await client.PutAsJsonAsync(path, new { name = "New", clearPlanSize = true, clearOpenedOn = true });
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var account = await response.Content.ReadFromJsonAsync<AccountViewModelResponse>();
        account!.PlanSize.Should().BeNull();
        account.OpenedOn.Should().BeNull();
    }

    /// <summary>
    /// 不接受金額和清除指令互相矛盾、或超過資料庫小數位的請求。
    /// </summary>
    [Fact]
    public async Task UpdateAccount_RejectsConflictsAndSubCentSizes()
    {
        var client = _factory.CreateClient();
        const string path = "/api/settings/accounts/a1";
        (await client.PutAsJsonAsync(path, new { name = "New", clearPlanSize = true, planSize = 10 }))
            .StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await client.PutAsJsonAsync(path, new { name = "New", clearOpenedOn = true, openedOn = "2026-05-20" }))
            .StatusCode.Should().Be(HttpStatusCode.BadRequest);
        (await client.PutAsJsonAsync(path, new { name = "New", planSize = 1.234m }))
            .StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task UpdateAccount_ArchivedFlag_RoundTripsThroughApi()
    {
        var client = _factory.CreateClient();
        _factory.Settings.Account = new AccountDataModel
        {
            UserId = TestAuthHandler.TestUserId,
            Id = "a1",
            PlatformId = "p1",
            Name = "Old",
        };

        var archived = await client.PutAsJsonAsync("/api/settings/accounts/a1", new { name = "Old", archived = true });
        archived.StatusCode.Should().Be(HttpStatusCode.OK);
        (await archived.Content.ReadFromJsonAsync<AccountViewModelResponse>())!.ArchivedAt.Should().NotBeNull();

        var unarchived = await client.PutAsJsonAsync("/api/settings/accounts/a1", new { name = "Old", archived = false });
        unarchived.StatusCode.Should().Be(HttpStatusCode.OK);
        (await unarchived.Content.ReadFromJsonAsync<AccountViewModelResponse>())!.ArchivedAt.Should().BeNull();
    }

    [Fact]
    public async Task UpdateAccount_ReturnsNotFound_ForAnotherUsersAccount()
    {
        var client = _factory.CreateClient();
        _factory.Settings.Account = new AccountDataModel
        {
            UserId = 999, // 他人的帳戶
            Id = "a1",
            PlatformId = "p1",
            Name = "Not mine",
        };

        var response = await client.PutAsJsonAsync("/api/settings/accounts/a1", new { name = "Hijacked" });

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task DeleteAccount_WithLedgerRows_Returns409()
    {
        var client = _factory.CreateClient();
        _factory.Transactions.AccountHasTransactions = true;

        var response = await client.DeleteAsync("/api/settings/accounts/a1");

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task DeleteAccount_WithoutLedgerRows_Returns204()
    {
        var client = _factory.CreateClient();
        _factory.Transactions.AccountHasTransactions = false;

        var response = await client.DeleteAsync("/api/settings/accounts/a1");

        response.StatusCode.Should().Be(HttpStatusCode.NoContent);
    }

    /// <summary>
    /// 帳戶底下還有交易 → 409，且回應訊息講的是**交易**而不是資金紀錄
    /// （兩者的補救動作不同：一個要去刪流水、一個要去刪交易）。
    /// </summary>
    [Fact]
    public async Task DeleteAccount_WithTrades_Returns409_AndSaysTrades()
    {
        var client = _factory.CreateClient();
        _factory.Trades.AccountHasTrades = true;

        var response = await client.DeleteAsync("/api/settings/accounts/a1");

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain("交易紀錄");
        body.Should().NotContain("資金紀錄", "訊息指錯資料種類會把使用者送去刪錯東西");
    }

    /// <summary>
    /// 既有的資金流水檢查仍優先：兩種資料都有時，先要求處理金流。
    /// </summary>
    [Fact]
    public async Task DeleteAccount_WithBothLedgerRowsAndTrades_ReportsLedgerFirst()
    {
        var client = _factory.CreateClient();
        _factory.Transactions.AccountHasTransactions = true;
        _factory.Trades.AccountHasTrades = true;

        var response = await client.DeleteAsync("/api/settings/accounts/a1");

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await response.Content.ReadAsStringAsync()).Should().Contain("資金紀錄");
    }

    /// <summary>
    /// 平台底下帳戶還有交易 → 409（見 <c>SettingsService.DeletePlatformAsync</c> 的說明：
    /// 不擋的話 CASCADE ＋ deferred 外鍵會變成 500）。
    /// </summary>
    [Fact]
    public async Task DeletePlatform_WithTradesUnderItsAccounts_Returns409()
    {
        var client = _factory.CreateClient();
        _factory.Trades.PlatformHasTrades = true;

        var response = await client.DeleteAsync("/api/settings/platforms/p1");

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        (await response.Content.ReadAsStringAsync()).Should().Contain("交易紀錄");
    }

    [Fact]
    public async Task DeletePlatform_WithLedgerRowsUnderItsAccounts_Returns409()
    {
        var client = _factory.CreateClient();
        _factory.Transactions.PlatformHasTransactions = true;

        // 隔一層：流水掛在帳戶上，平台刪除會 CASCADE 到帳戶，故平台層也要擋。
        var response = await client.DeleteAsync("/api/settings/platforms/p1");

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task DeletePlatform_WithoutLedgerRows_Returns204()
    {
        var client = _factory.CreateClient();
        _factory.Transactions.PlatformHasTransactions = false;

        var response = await client.DeleteAsync("/api/settings/platforms/p1");

        response.StatusCode.Should().Be(HttpStatusCode.NoContent);
    }

    /// <summary>
    /// 以共用替身取代設定與資金帳本 Repository（脫離真實資料庫），並以測試認證方案登入。
    /// 替身以單例註冊，讓測試能在發出請求前調整其行為。
    /// </summary>
    public class TestApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        /// <summary>
        /// 設定 Repository 替身。
        /// </summary>
        public StubSettingsRepository Settings { get; } = new();

        /// <summary>
        /// 資金帳本 Repository 替身。
        /// </summary>
        public StubAccountTransactionRepository Transactions { get; } = new();

        /// <summary>
        /// 交易 Repository 替身（刪除保護用）。
        /// </summary>
        public StubTradeRepository Trades { get; } = new();

        /// <summary>
        /// 還原替身狀態（每個測試開始時呼叫）。
        /// </summary>
        public void Reset()
        {
            Trades.Reset();
            Settings.Account = new AccountDataModel
            {
                UserId = TestAuthHandler.TestUserId,
                Id = "a1",
                PlatformId = "p1",
                Name = "Main",
                Stage = "Evaluation",
                Status = "Active",
            };
            Settings.PlatformExists = true;
            Transactions.AccountHasTransactions = null;
            Transactions.PlatformHasTransactions = false;
            Transactions.Rows.Clear();
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<ISettingsRepository>();
                services.AddSingleton<ISettingsRepository>(Settings);
                services.RemoveAll<IAccountTransactionRepository>();
                services.AddSingleton<IAccountTransactionRepository>(Transactions);
                services.RemoveAll<ITradeRepository>();
                services.AddSingleton<ITradeRepository>(Trades);

                services
                    .AddAuthentication(TestAuthHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.SchemeName, _ => { });
            });
        }
    }

    /// <summary>
    /// 對應 API 的 ViewModel（camelCase JSON）。
    /// </summary>
    private class AccountViewModelResponse
    {
        public string Id { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public decimal? PlanSize { get; set; }
        public string Stage { get; set; } = string.Empty;
        public string Status { get; set; } = string.Empty;
        public string? OpenedOn { get; set; }
        public DateTimeOffset? ArchivedAt { get; set; }
    }
}
