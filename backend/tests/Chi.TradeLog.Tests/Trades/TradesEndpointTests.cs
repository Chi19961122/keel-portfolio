using System.Net;
using System.Net.Http.Json;
using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Instruments;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Repositories.Trades;
using Chi.TradeLog.Tests.TestAuth;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.AspNetCore.Hosting;
using Xunit;

namespace Chi.TradeLog.Tests.Trades;

public class TradesEndpointTests : IClassFixture<TradesEndpointTests.TestApiFactory>
{
    private readonly TestApiFactory _factory;

    public TradesEndpointTests(TestApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task GetTrades_WithAccountId_ReturnsMappedViewModels()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/trades?accountIds=a1");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var trades = await response.Content.ReadFromJsonAsync<List<TradeViewModelResponse>>();
        trades.Should().NotBeNull();
        trades!.Should().ContainSingle();
        var trade = trades![0];
        trade.Sym.Should().Be("NVDA");
        trade.Side.Should().Be("Short");
        trade.Date.Should().Be("2026-07-09");
        trade.Tags.Should().ContainSingle().Which.Should().Be("trend");
    }

    /// <summary>
    /// 提醒查詢不接受無效日期與空白帳戶，避免意外退回查詢全部歷史的路徑。
    /// </summary>
    [Theory]
    [InlineData("2026-02-29?accountIds=a1")]
    [InlineData("invalid?accountIds=a1")]
    [InlineData("2026-02-28")]
    [InlineData("2026-02-28?accountIds=%20")]
    public async Task MissingJournal_InvalidDayOrScope_ReturnsBadRequest(string query)
    {
        var client = _factory.CreateClient();
        var response = await client.GetAsync("/api/trades/missing-journal/" + query);
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task GetTrades_WithoutAccountIds_ReturnsBadRequest()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/trades");

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task CreateTrade_WithValidBody_Returns201AndComputedPnl()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/trades", new
        {
            accountId = "a1",
            sym = "aapl",
            side = "Long",
            entry = 100m,
            exit = 110m,
            qty = 10,
            date = "2026-07-08",
            tags = new[] { "breakout" },
        });

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var trade = await response.Content.ReadFromJsonAsync<TradeViewModelResponse>();
        trade!.Sym.Should().Be("AAPL");
        trade.Pnl.Should().Be(100m); // (110 - 100) * 10
        trade.Date.Should().Be("2026-07-08");
    }

    [Fact]
    public async Task CreateTrade_WithInvalidBody_Returns400()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/trades", new
        {
            accountId = "a1",
            sym = "AAPL",
            side = "Long",
            entry = 100m,
            exit = 110m,
            qty = 0, // 無效
            date = "2026-07-08",
        });

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    /// <summary>
    /// 刪除成功回 200 並帶 <c>journalDeleted</c>（原本是 204 無內容）。
    /// 前端需要知道這筆交易的筆記到底有沒有被一併刪除，才能照實顯示——
    /// 沒有筆記時說「筆記已一併刪除」就是在騙人（語意與真實 SQL 見 <c>TradeJournalEndpointTests</c>）。
    /// </summary>
    [Fact]
    public async Task DeleteTrade_Returns200WithJournalDeletedFlag()
    {
        var client = _factory.CreateClient();

        var response = await client.DeleteAsync("/api/trades/1");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain("journalDeleted");
    }

    /// <summary>
    /// T14：<c>journalMoved</c> 已於逐筆交易筆記計畫 S2 移除（筆記以 <c>trade_id</c> 綁定，沒有搬移這件事），
    /// 任何交易回應都不得再出現這個欄位。
    /// </summary>
    [Fact]
    public async Task GetTrades_ResponseDoesNotExposeJournalMovedFlag()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/trades?accountIds=a1");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync();
        // 先確認 body 真的是交易清單（否則「不含某欄位」在空回應上也會成立，變成假綠）。
        body.Should().Contain("NVDA");
        body.Should().NotContain("journalMoved");
    }

    /// <summary>
    /// T14（新增路徑）：<c>POST /api/trades</c> 的回應同樣不得帶 <c>journalMoved</c>。
    /// </summary>
    [Fact]
    public async Task CreateTrade_ResponseDoesNotExposeJournalMovedFlag()
    {
        var client = _factory.CreateClient();

        var response = await client.PostAsJsonAsync("/api/trades", new
        {
            accountId = "a1",
            sym = "aapl",
            side = "Long",
            entry = 100m,
            exit = 110m,
            qty = 10,
            date = "2026-07-08",
            tags = new[] { "breakout" },
        });

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain("AAPL");
        body.Should().NotContain("journalMoved");
    }

    /// <summary>
    /// 不送 <c>accountId</c> 的舊形狀請求必須照常成功（相容性）——
    /// validator 若對 <c>AccountId</c> 加上 <c>NotEmpty()</c>，這條會變成 400 而變紅。
    /// 回應不再帶 <c>journalMoved</c>（計畫 S2）。
    /// </summary>
    [Fact]
    public async Task UpdateTrade_WithoutAccountId_Succeeds()
    {
        var client = _factory.CreateClient();

        var response = await client.PutAsJsonAsync("/api/trades/1", new
        {
            sym = "aapl",
            side = "Long",
            entry = 100m,
            exit = 110m,
            qty = 10,
            date = "2026-07-08",
            tags = new[] { "breakout" },
        });

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var body = await response.Content.ReadAsStringAsync();
        body.Should().Contain("AAPL", "先確認 body 真的是更新後的交易，否則「不含某欄位」在空回應上也成立");
        body.Should().NotContain("journalMoved");
    }

    /// <summary>
    /// <c>PUT /api/trades/{id}</c> 的回應欄位集合必須**等於** <c>GET /api/trades</c> 單筆的欄位集合
    /// （即 <c>TradeViewModel</c>）——計畫 S2 的新合約：更新回應不再是多帶旗標的擴充形狀。
    /// 用「完整集合」比對，而不是只斷言少了某一欄（ENGINEERING_SYSTEM 5 節：只測其中一項的測試抓不到做了一半）。
    /// </summary>
    [Fact]
    public async Task UpdateTrade_ResponseFieldSet_EqualsTradeViewModel()
    {
        var client = _factory.CreateClient();

        var list = await client.GetAsync("/api/trades?accountIds=a1");
        var update = await client.PutAsJsonAsync("/api/trades/1", new
        {
            accountId = "a1",
            sym = "MNQ",
            side = "Long",
            entry = 100m,
            exit = 110m,
            qty = 1,
            date = "2026-07-08",
            tags = new[] { "breakout" },
        });

        update.StatusCode.Should().Be(HttpStatusCode.OK);
        using var listJson = System.Text.Json.JsonDocument.Parse(await list.Content.ReadAsStringAsync());
        using var updateJson = System.Text.Json.JsonDocument.Parse(await update.Content.ReadAsStringAsync());
        var listFields = listJson.RootElement[0].EnumerateObject().Select(p => p.Name).ToList();
        var updateFields = updateJson.RootElement.EnumerateObject().Select(p => p.Name).ToList();

        listFields.Should().NotBeEmpty();
        updateFields.Should().BeEquivalentTo(listFields);
    }

    /// <summary>
    /// API 文件（Swagger 由 ApiExplorer 的 metadata 產生）必須與新合約一致：
    /// <c>PUT /api/trades/{id}</c> 只宣告 200（<c>TradeViewModel</c>）／400／404，**沒有 409**。
    /// </summary>
    [Fact]
    public void UpdateTrade_ApiMetadata_Declares200TradeViewModel_And_No409()
    {
        var provider = _factory.Services
            .GetRequiredService<Microsoft.AspNetCore.Mvc.ApiExplorer.IApiDescriptionGroupCollectionProvider>();
        var put = provider.ApiDescriptionGroups.Items
            .SelectMany(group => group.Items)
            .Single(d => d.HttpMethod == "PUT" && d.RelativePath == "api/Trades/{id}");

        put.SupportedResponseTypes.Select(r => r.StatusCode).Should().BeEquivalentTo([200, 400, 404]);
        put.SupportedResponseTypes.Single(r => r.StatusCode == 200).Type
            .Should().Be(typeof(Chi.TradeLog.Api.Models.ViewModels.TradeViewModel));
    }

    /// <summary>
    /// 產生出來的 Swagger 文件本身（含 XML <c>&lt;response&gt;</c> 註解合併後的結果）：
    /// <c>PUT /api/trades/{id}</c> 只有 200／400／404（沒有 409）、200 參照 <c>TradeViewModel</c>，
    /// 且任何 schema 都不再有 <c>journalMoved</c> 屬性、也不再有 <c>UpdateTradeViewModel</c> schema。
    /// <para>
    /// 只看 ApiExplorer 不夠：Swashbuckle 會把 XML 註解裡的 <c>&lt;response code="409"&gt;</c> 也加進文件，
    /// 漏刪註解時文件仍會宣稱有 409。
    /// </para>
    /// </summary>
    [Fact]
    public async Task SwaggerDocument_UpdateTrade_Has_No409_And_No_JournalMoved()
    {
        var swagger = _factory.Services.GetRequiredService<Swashbuckle.AspNetCore.Swagger.ISwaggerProvider>()
            .GetSwagger("v1");
        await using var writer = new StringWriter();
        swagger.SerializeAsV3(new Microsoft.OpenApi.OpenApiJsonWriter(writer));
        using var json = System.Text.Json.JsonDocument.Parse(writer.ToString());

        var putResponses = json.RootElement.GetProperty("paths").GetProperty("/api/Trades/{id}")
            .GetProperty("put").GetProperty("responses");
        putResponses.EnumerateObject().Select(p => p.Name).Should().BeEquivalentTo(["200", "400", "404"]);
        putResponses.GetProperty("200").GetRawText().Should().Contain("#/components/schemas/TradeViewModel");

        var schemas = json.RootElement.GetProperty("components").GetProperty("schemas");
        var schemaNames = schemas.EnumerateObject().Select(p => p.Name).ToList();
        schemaNames.Should().Contain("TradeViewModel", "先確認文件真的產生了交易的 schema");
        schemaNames.Should().NotContain("UpdateTradeViewModel");
        var propertyNames = schemas.EnumerateObject()
            .Where(schema => schema.Value.TryGetProperty("properties", out _))
            .SelectMany(schema => schema.Value.GetProperty("properties").EnumerateObject().Select(p => p.Name))
            .ToList();
        propertyNames.Should().Contain("journalDeleted", "先確認屬性列舉真的走到了交易相關 schema");
        propertyNames.Should().NotContain("journalMoved");
    }

    [Fact]
    public async Task GetTrades_PassesAuthenticatedUserIdToRepository()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/trades?accountIds=a1");

        // 多租戶隔離：Controller 應把 JWT sub 的使用者 ID 一路帶到 Repository 查詢條件。
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        StubTradeRepository.LastCondition.Should().NotBeNull();
        StubTradeRepository.LastCondition!.UserId.Should().Be(TestAuthHandler.TestUserId);
    }

    /// <summary>
    /// 覆寫 ITradeRepository 以脫離真實資料庫；環境設為 Testing 以略過 migration。
    /// </summary>
    public class TestApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<ITradeRepository>();
                services.AddScoped<ITradeRepository, StubTradeRepository>();

                // 帳戶歸屬檢查改用替身（避免依賴真實資料庫）。
                services.RemoveAll<ISettingsRepository>();
                services.AddScoped<ISettingsRepository, StubSettingsRepository>();

                // 商品規格查詢改用替身：B3 起 Create/Update 會查 instruments 計算 pnl/charges，
                // 未替換時會連真實資料庫（CI 無 postgres 即 500；本機 docker 開著會假綠）。
                services.RemoveAll<IInstrumentRepository>();
                services.AddScoped<IInstrumentRepository, StubInstrumentRepository>();

                // 以測試認證方案覆寫預設，讓受保護端點在測試中可存取。
                services
                    .AddAuthentication(TestAuthHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.SchemeName, _ => { });
            });
        }
    }

    /// <summary>
    /// 回傳固定資料的 ITradeRepository 替身；記錄最後一次查詢條件供隔離測試檢查。
    /// </summary>
    private class StubTradeRepository : ITradeRepository
    {
        // 端點測試每個 request 建立新 scope，改以 static 讓測試可讀取最後一次條件。
        public static TradeQueryCondition? LastCondition { get; private set; }

        public Task<IReadOnlyList<TradeDataModel>> GetByAccountsAsync(
            TradeQueryCondition condition,
            CancellationToken cancellationToken = default)
        {
            LastCondition = condition;
            // 僅回傳屬於測試使用者（sub=1）的資料，模擬 SQL 的 user_id 過濾。
            IReadOnlyList<TradeDataModel> rows = condition.AccountIds.Contains("a1") && condition.UserId == TestAuthHandler.TestUserId
                ?
                [
                    new TradeDataModel
                    {
                        Id = 1,
                        AccountId = "a1",
                        Symbol = "NVDA",
                        Side = "Short",
                        EntryPrice = 420.10m,
                        ExitPrice = 405.60m,
                        Quantity = 25,
                        Pnl = -362.50m,
                        TradedOn = new DateOnly(2026, 7, 9),
                        HoldingMinutes = 55,
                        Tags = ["trend"],
                    },
                ]
                : [];
            return Task.FromResult(rows);
        }

        public Task<long> InsertAsync(TradeDataModel trade, CancellationToken cancellationToken = default, Guid? requestId = null)
            => Task.FromResult(123L);

        public Task<int> InsertManyAsync(IReadOnlyList<TradeDataModel> trades, CancellationToken cancellationToken = default, Guid? requestId = null)
            => Task.FromResult(trades.Count);

        public Task<int> UpdateAsync(TradeDataModel trade, CancellationToken cancellationToken = default)
            => Task.FromResult(1);

        public Task<TradeDataModel?> GetByIdAsync(long id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult<TradeDataModel?>(new TradeDataModel { Id = id, UserId = userId, AccountId = "a1" });

        public Task<int> DeleteAsync(long id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(userId == TestAuthHandler.TestUserId ? 1 : 0);

                public Task<(decimal? AverageLoss, int LosingTradeCount)> GetAverageLossAsync(
            long userId, CancellationToken cancellationToken = default)
            => Task.FromResult<(decimal?, int)>((null, 0));

        public Task<(int TradesDeleted, bool HadTradeJournal, int FrozenCopiesDeleted)> DeleteWithJournalAsync(
            long id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult((userId == TestAuthHandler.TestUserId ? 1 : 0, false, 0));

        public Task<bool> ExistsForAccountAsync(long userId, string accountId, CancellationToken cancellationToken = default)
            => Task.FromResult(false);

        public Task<bool> ExistsForPlatformAsync(long userId, string platformId, CancellationToken cancellationToken = default)
            => Task.FromResult(false);
    }

    /// <summary>
    /// 對應 API 的 ViewModel（camelCase JSON）。
    /// </summary>
    private class TradeViewModelResponse
    {
        public string Id { get; set; } = string.Empty;
        public string AccountId { get; set; } = string.Empty;
        public string Sym { get; set; } = string.Empty;
        public string Side { get; set; } = string.Empty;
        public decimal R { get; set; }
        public decimal Pnl { get; set; }
        public decimal Entry { get; set; }
        public decimal Exit { get; set; }
        public int Qty { get; set; }
        public string Date { get; set; } = string.Empty;
        public List<string> Tags { get; set; } = [];
        public int? HoldingMinutes { get; set; }
    }
}
