using Chi.TradeLog.Common.Models;
using System.Net;
using System.Net.Http.Json;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.AccountTransactions;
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

namespace Chi.TradeLog.Tests.Transactions;

public class TransactionsEndpointTests : IClassFixture<TransactionsEndpointTests.TestApiFactory>
{
    /// <summary>
    /// 「使用者 A」——資料的真正擁有者；測試的登入身分（<see cref="TestAuthHandler.TestUserId"/>）
    /// 則扮演「使用者 B」，用來驗證跨租戶存取一律 404。
    /// </summary>
    private const long OtherUserId = 999;

    private readonly TestApiFactory _factory;

    public TransactionsEndpointTests(TestApiFactory factory)
    {
        _factory = factory;
        _factory.Reset();
    }

    [Fact]
    public async Task GetTransactions_ReturnsOnlyOwnRows()
    {
        var client = _factory.CreateClient();
        _factory.Transactions.Rows.AddRange(
        [
            new AccountTransactionDataModel { Id = 1, UserId = TestAuthHandler.TestUserId, AccountId = "a1", Type = "eval_fee", Amount = -159m, OccurredOn = new DateOnly(2026, 7, 1) },
            new AccountTransactionDataModel { Id = 2, UserId = OtherUserId, AccountId = "a9", Type = "payout", Amount = 5000m, OccurredOn = new DateOnly(2026, 7, 5) },
        ]);

        var response = await client.GetAsync("/api/transactions");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var rows = await response.Content.ReadFromJsonAsync<List<TransactionViewModelResponse>>();
        rows.Should().ContainSingle();
        rows![0].AccountId.Should().Be("a1");
        rows[0].Amount.Should().Be(-159m);
        rows[0].Id.Should().Be("1");
    }

    [Fact]
    public async Task CreateTransaction_WithPositiveAmount_StoresSignedByType()
    {
        var client = _factory.CreateClient();

        var requestId = Guid.NewGuid();
        var fee = await client.PostAsJsonAsync("/api/transactions", new
        {
            requestId,
            accountId = "a1",
            type = "eval_fee",
            amount = 159m,
            occurredOn = "2026-07-20",
            note = "Apex 100K eval",
        });
        _factory.Transactions.LastRequestId.Should().Be(requestId);
        var payout = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId = "a1",
            type = "payout",
            amount = 1200m,
            occurredOn = "2026-07-22",
        });

        fee.StatusCode.Should().Be(HttpStatusCode.Created);
        var feeBody = await fee.Content.ReadFromJsonAsync<TransactionViewModelResponse>();
        feeBody!.Amount.Should().Be(-159m);
        feeBody.Note.Should().Be("Apex 100K eval");
        feeBody.OccurredOn.Should().Be("2026-07-20");

        payout.StatusCode.Should().Be(HttpStatusCode.Created);
        _factory.Transactions.LastRequestId.Should().BeNull();
        var payoutBody = await payout.Content.ReadFromJsonAsync<TransactionViewModelResponse>();
        payoutBody!.Amount.Should().Be(1200m);
    }

    /// <summary>
    /// 評估中的帳戶記錄出金要回 409 並說明原因——走查員在「考核中」帳戶記了 $1,500 出金
    /// 而 App 毫無異議。這是使用者選錯了，不是系統錯誤，所以訊息要說得出為什麼不行、怎麼做才對。
    /// </summary>
    [Fact]
    public async Task CreateTransaction_PayoutOnEvaluationAccount_Returns409WithReason()
    {
        var client = _factory.CreateClient();
        _factory.Settings.Account!.Stage = AccountStages.Evaluation;

        var response = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId = "a1",
            type = "payout",
            amount = 1500m,
            occurredOn = "2026-07-20",
        });

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);

        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain("評估中", "訊息要指出帳戶目前的階段");
        body.Should().Contain("Funded", "訊息要告訴使用者怎麼做才對");

        _factory.Transactions.Rows.Should().BeEmpty("被擋下時不得寫入任何資料");
    }

    [Theory]
    [InlineData("bonus")]        // 不在 allowlist
    [InlineData("EVAL_FEE")]     // 大小寫不符（與 DB CHECK 一致，只收小寫）
    [InlineData("")]
    public async Task CreateTransaction_WithInvalidType_Returns400(string type)
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId = "a1",
            type,
            amount = 100m,
            occurredOn = "2026-07-20",
        });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-100)]
    [InlineData(1_000_001)]
    public async Task CreateTransaction_WithOutOfRangeAmount_Returns400(decimal amount)
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId = "a1",
            type = "payout",
            amount,
            occurredOn = "2026-07-20",
        });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    /// <summary>
    /// 防止新增時自動捨入成 0.00，或修改時改寫為使用者未輸入的實際金額。
    /// 可精確表示的尾端零與一分仍須接受。
    /// </summary>
    [Fact]
    public async Task CreateAndUpdate_RejectFractionalCentsAndPreserveOriginalAmount()
    {
        var client = _factory.CreateClient();
        var invalid = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId = "a1",
            type = "eval_fee",
            amount = 0.001m,
            occurredOn = "2026-07-20",
        });
        invalid.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        _factory.Transactions.Rows.Should().BeEmpty();

        var created = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId = "a1",
            type = "eval_fee",
            amount = 0.010m,
            occurredOn = "2026-07-20",
        });
        created.StatusCode.Should().Be(HttpStatusCode.Created);
        var saved = await created.Content.ReadFromJsonAsync<TransactionViewModelResponse>();
        saved!.Amount.Should().Be(-0.01m);

        var update = await client.PutAsJsonAsync($"/api/transactions/{saved.Id}", new
        {
            type = "reset_fee",
            amount = 81.005m,
            occurredOn = "2026-07-21",
        });

        update.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        var row = _factory.Transactions.Rows.Should().ContainSingle().Which;
        row.Amount.Should().Be(-0.01m);
        row.Type.Should().Be("eval_fee");
    }

    [Fact]
    public async Task CreateTransaction_WithOverlongNote_Returns400()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId = "a1",
            type = "payout",
            amount = 100m,
            occurredOn = "2026-07-20",
            note = new string('x', 501),
        });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task CreateTransaction_WithoutOccurredOn_Returns400()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId = "a1",
            type = "payout",
            amount = 100m,
        });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task CreateTransaction_BoundToAnotherUsersAccount_Returns404()
    {
        var client = _factory.CreateClient();
        // 帳戶屬於使用者 A：AccountExistsAsync(accountId, 本人) 為 false。
        _factory.Settings.AccountExists = false;

        var response = await client.PostAsJsonAsync("/api/transactions", new
        {
            accountId = "user-a-account",
            type = "payout",
            amount = 1000m,
            occurredOn = "2026-07-20",
        });

        // 404 而非 403：不洩漏該帳戶是否存在。
        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        _factory.Transactions.Rows.Should().BeEmpty();
    }

    [Fact]
    public async Task GetTransaction_ForAnotherUsersRow_Returns404()
    {
        var client = _factory.CreateClient();
        SeedOtherUsersRow();

        var response = await client.GetAsync("/api/transactions/7");

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
    }

    [Fact]
    public async Task UpdateTransaction_ForAnotherUsersRow_Returns404_AndLeavesRowIntact()
    {
        var client = _factory.CreateClient();
        SeedOtherUsersRow();

        var response = await client.PutAsJsonAsync("/api/transactions/7", new
        {
            type = "payout",
            amount = 1m,
            occurredOn = "2026-07-25",
        });

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        _factory.Transactions.Rows.Single().Amount.Should().Be(5000m);
    }

    [Fact]
    public async Task DeleteTransaction_ForAnotherUsersRow_Returns404_AndLeavesRowIntact()
    {
        var client = _factory.CreateClient();
        SeedOtherUsersRow();

        var response = await client.DeleteAsync("/api/transactions/7");

        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        _factory.Transactions.Rows.Should().ContainSingle();
    }

    [Fact]
    public async Task UpdateAndDeleteOwnTransaction_Succeeds()
    {
        var client = _factory.CreateClient();
        _factory.Transactions.Rows.Add(new AccountTransactionDataModel
        {
            Id = 7,
            UserId = TestAuthHandler.TestUserId,
            AccountId = "a1",
            Type = "eval_fee",
            Amount = -159m,
            OccurredOn = new DateOnly(2026, 7, 1),
        });

        var updated = await client.PutAsJsonAsync("/api/transactions/7", new
        {
            type = "reset_fee",
            amount = 80m,
            occurredOn = "2026-07-10",
        });
        updated.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await updated.Content.ReadFromJsonAsync<TransactionViewModelResponse>();
        body!.Amount.Should().Be(-80m);
        body.AccountId.Should().Be("a1"); // 帳戶不因編輯而改變

        var deleted = await client.DeleteAsync("/api/transactions/7");
        deleted.StatusCode.Should().Be(HttpStatusCode.NoContent);
        _factory.Transactions.Rows.Should().BeEmpty();
    }

    private void SeedOtherUsersRow() => _factory.Transactions.Rows.Add(new AccountTransactionDataModel
    {
        Id = 7,
        UserId = OtherUserId,
        AccountId = "user-a-account",
        Type = "payout",
        Amount = 5000m,
        OccurredOn = new DateOnly(2026, 7, 1),
    });

    /// <summary>
    /// 以共用替身取代資金帳本與設定 Repository（脫離真實資料庫），並以測試認證方案登入。
    /// </summary>
    public class TestApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        /// <summary>
        /// 設定 Repository 替身（供帳戶歸屬檢查）。
        /// </summary>
        public StubSettingsRepository Settings { get; } = new();

        /// <summary>
        /// 資金帳本 Repository 替身。
        /// </summary>
        public StubAccountTransactionRepository Transactions { get; } = new();

        /// <summary>
        /// 還原替身狀態（每個測試開始時呼叫）。
        /// </summary>
        public void Reset()
        {
            Settings.AccountExists = true;
            // 端點測試多半在驗金額符號與租戶隔離，需要能記錄出金，故預設用**資助中**帳戶。
            // 共用替身預設是 Evaluation，沿用會讓這些測試撞到「評估中不得出金」的階段規則而失焦；
            // 階段規則本身另有專屬測試（AccountTransactionServiceTests）。
            Settings.Account = new AccountDataModel
            {
                UserId = TestAuthHandler.TestUserId,
                Id = "a1",
                PlatformId = "p1",
                Name = "Main",
                Stage = AccountStages.Funded,
                Status = "Active",
            };
            Transactions.Rows.Clear();
            Transactions.AccountHasTransactions = null;
            Transactions.PlatformHasTransactions = false;
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IAccountTransactionRepository>();
                services.AddSingleton<IAccountTransactionRepository>(Transactions);
                services.RemoveAll<ISettingsRepository>();
                services.AddSingleton<ISettingsRepository>(Settings);

                services
                    .AddAuthentication(TestAuthHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.SchemeName, _ => { });
            });
        }
    }

    /// <summary>
    /// 對應 API 的 ViewModel（camelCase JSON）。
    /// </summary>
    private class TransactionViewModelResponse
    {
        public string Id { get; set; } = string.Empty;
        public string AccountId { get; set; } = string.Empty;
        public string Type { get; set; } = string.Empty;
        public decimal Amount { get; set; }
        public string OccurredOn { get; set; } = string.Empty;
        public string? Note { get; set; }
    }
}
