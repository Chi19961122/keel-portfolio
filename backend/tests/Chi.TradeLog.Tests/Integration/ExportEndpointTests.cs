using System.Net;
using System.Net.Http.Json;
using System.Text.Json.Serialization;
using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.AccountTransactions;
using Chi.TradeLog.Repositories.DailySummary;
using Chi.TradeLog.Repositories.Journal;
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

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 匯出端點的整合測試。
/// <para>
/// <b>匯出是最該驗多租戶隔離的地方</b>：它一次撈出使用者的**全部**資料（設定、交易、
/// 日記完整 notes、紀律規則），任何一處漏帶 <c>user_id</c> 都會變成整包資料外洩，
/// 而不是少數幾列的問題。
/// </para>
/// <para>
/// 替身以 <c>userId</c> 過濾，模擬 Repository 的 SQL 條件（真實 SQL 的 <c>user_id</c>
/// 過濾另由 <see cref="DatabaseBackedLedgerTests"/> 對真實 schema 驗證）。
/// 登入者刻意為使用者 2、另在使用者 1 之下放對照資料，見 <see cref="ExportTestAuthHandler"/>。
/// </para>
/// </summary>
public class ExportEndpointTests : IClassFixture<ExportEndpointTests.ExportApiFactory>
{
    private readonly ExportApiFactory _factory;

    public ExportEndpointTests(ExportApiFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task Export_ReturnsOnlyCurrentUsersData()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/export");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var export = await response.Content.ReadFromJsonAsync<ExportResponse>();
        export.Should().NotBeNull();

        // **先確認匯出真的有內容**：空集合會讓下面所有 NotContain 斷言 vacuously 通過，
        // 那時「沒有洩漏」只是因為什麼都沒有，證明不了隔離有效。
        export!.Trades.Should().HaveCount(2, "使用者 2 有兩筆交易；數量不符代表替身或組裝邏輯有問題");
        export.Journals.Should().ContainSingle("使用者 2 有一篇交易筆記");

        // 平台：只有使用者 2 的。單獨斷言平台，否則平台過濾器壞掉時，
        // 洩漏的平台底下沒有帳戶，光看帳戶清單察覺不到。
        export.Settings.Platforms.Select(p => p.Id).Should().BeEquivalentTo(["u2-p1"]);

        // 帳戶：只有使用者 2 的。替身裡刻意有一個「掛在使用者 2 的平台底下、但擁有者是
        // 使用者 1」的帳戶（u1-a-crossmounted）——唯有帳戶查詢自己帶 user_id 才擋得住；
        // 少了它，帳戶過濾器壞掉會被平台過濾器遮住而測不出來（已用 mutation 驗證過）。
        var accountIds = export.Settings.Platforms.SelectMany(p => p.Accounts).Select(a => a.Id).ToArray();
        accountIds.Should().BeEquivalentTo(["u2-a1", "u2-a2"]);
        accountIds.Should().NotContain("u1-a-crossmounted", "帳戶查詢必須自己帶 user_id，不能只靠平台過濾");

        // 交易：只有使用者 2 的。
        export.Trades.Should().OnlyContain(t => t.Sym.StartsWith("U2"));
        export.Trades.Should().NotContain(t => t.Sym == "U1LEAK");

        // 交易筆記：只有使用者 2 的（另一位使用者的私密筆記絕不能出現），且以 tradeId 對回自己的交易。
        export.Journals.Should().OnlyContain(j => j.AccountId.StartsWith("u2-"));
        export.Journals.Should().NotContain(j => j.Notes.Contains("其他使用者的私密日記"));
        export.Journals.Select(j => j.TradeId).Should().BeSubsetOf(export.Trades.Select(t => t.Id));

        // 紀律規則：只有使用者 2 的。
        export.DisciplineRules.Should().Contain("user2");
        export.DisciplineRules.Should().NotContain("user1");
    }

    /// <summary>
    /// 匯出必須帶交易備註，且**只帶自己的**。
    /// <para>
    /// 兩件事一起驗：(1) 全資料匯出若漏掉備註，使用者匯出後會以為自己沒寫過；
    /// (2) 多租戶鐵律——第二位使用者的備註絕不能出現在別人的匯出裡。備註是自由文字，
    /// 外洩的內容比數字更私密。
    /// </para>
    /// </summary>
    [Fact]
    public async Task Export_IncludesOwnTradeNotes_AndNeverAnotherUsers()
    {
        var client = _factory.CreateClient();

        var export = await (await client.GetAsync("/api/export")).Content.ReadFromJsonAsync<ExportResponse>();

        export!.Trades.Should().HaveCount(2);
        export.Trades.Should().Contain(t => t.Notes == "我自己的備註：這筆追高了", "匯出要包含自己的備註");
        export.Trades.Should().Contain(t => t.Notes == null, "沒寫備註的交易匯出為 null，不是空字串");

        export.Trades.Should().NotContain(
            t => t.Notes != null && t.Notes.Contains("別人的"),
            "第二位使用者的備註不得出現在本人的匯出中");
    }

    /// <summary>
    /// 匯出的 trades 必須落在匯出的 accounts 範圍內。
    /// Controller 先由 settings 組出 accountIds 再據以查交易，兩者不一致代表組裝邏輯有誤
    /// （例如漏了某個平台的帳戶，使用者會拿到一份「少了一部分交易」的匯出而不自知）。
    /// </summary>
    [Fact]
    public async Task Export_TradesAreConsistentWithAccountList()
    {
        var client = _factory.CreateClient();

        var export = await (await client.GetAsync("/api/export")).Content.ReadFromJsonAsync<ExportResponse>();

        var accountIds = export!.Settings.Platforms.SelectMany(p => p.Accounts).Select(a => a.Id).ToHashSet();
        export.Trades.Should().NotBeEmpty();
        export.Trades.Should().OnlyContain(t => accountIds.Contains(t.AccountId));

        // 兩個帳戶都要有交易被撈到——否則「只查了第一個帳戶」這種 bug 會漏測。
        export.Trades.Select(t => t.AccountId).Distinct().Should().BeEquivalentTo(["u2-a1", "u2-a2"]);
    }

    /// <summary>
    /// 匯出必須帶**完整 notes**（清單 API 為了效能只回摘要，匯出不能跟著只給摘要，
    /// 否則使用者以為備份了日記、實際只備份到 140 字摘要）。
    /// </summary>
    [Fact]
    public async Task Export_JournalsIncludeFullNotes()
    {
        var client = _factory.CreateClient();

        var export = await (await client.GetAsync("/api/export")).Content.ReadFromJsonAsync<ExportResponse>();

        var journal = export!.Journals.Should().ContainSingle().Subject;
        journal.Notes.Should().Be(LongNotes);
        journal.Notes.Should().NotBeEmpty();
    }

    /// <summary>
    /// 未認證不得匯出——這是整包資料，匿名可讀等於全站資料公開。
    /// </summary>
    [Fact]
    public async Task Export_RequiresAuthentication()
    {
        using var anonymousFactory = new AnonymousApiFactory();
        var client = anonymousFactory.CreateClient();

        var response = await client.GetAsync("/api/export");

        response.StatusCode.Should().BeOneOf(HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden);
    }

    /// <summary>
    /// 示範帳號（唯讀展示模式）必須仍能匯出：匯出是 GET，不該被寫入封鎖 filter 誤擋。
    /// </summary>
    [Fact]
    public async Task Export_IsAllowed_ForDemoAccount()
    {
        using var demoFactory = new DemoExportApiFactory();
        var client = demoFactory.CreateClient();

        var response = await client.GetAsync("/api/export");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    private const string LongNotes =
        "<p>完整日記內容，含內嵌截圖：</p><img src=\"data:image/jpeg;base64,/9j/4AAQSkZJRg\">"
        + "<p>這段刻意超過清單摘要的 140 字上限，用來證明匯出帶的是完整 notes 而不是摘要。"
        + "如果匯出只給摘要，使用者會以為自己備份了日記，實際上備份到的是被截斷的純文字，"
        + "而且截圖完全不見——那種資料遺失要等到真的需要還原時才會發現，屆時已經來不及了。</p>";

    /// <summary>
    /// 以使用者 2 身分認證的匯出測試 factory。
    /// </summary>
    public class ExportApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(services =>
            {
                ReplaceRepositories(services);
                services
                    .AddAuthentication(ExportTestAuthHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, ExportTestAuthHandler>(
                        ExportTestAuthHandler.SchemeName, _ => { });
            });
        }
    }

    /// <summary>
    /// 以示範帳號身分認證的匯出測試 factory。
    /// </summary>
    public class DemoExportApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(services =>
            {
                ReplaceRepositories(services);
                services
                    .AddAuthentication(DemoTestAuthHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, DemoTestAuthHandler>(
                        DemoTestAuthHandler.SchemeName, _ => { });
            });
        }
    }

    /// <summary>
    /// 不覆寫認證方案的 factory（維持正式 JWT 設定，無權杖即未認證）。
    /// </summary>
    public class AnonymousApiFactory : WebApplicationFactory<ReferenceProgram>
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
        services.AddScoped<ISettingsRepository, TenantAwareSettingsRepository>();
        services.RemoveAll<ITradeRepository>();
        services.AddScoped<ITradeRepository, TenantAwareTradeRepository>();
        services.RemoveAll<ITradeJournalRepository>();
        services.AddScoped<ITradeJournalRepository, TenantAwareTradeJournalRepository>();
        services.RemoveAll<IAccountTransactionRepository>();
        services.AddScoped<IAccountTransactionRepository, StubAccountTransactionRepository>();
        services.RemoveAll<IDailySummaryRepository>();
        services.AddScoped<IDailySummaryRepository, EmptyDailyRepository>();
    }

    /// <summary>
    /// 不連資料庫的端點測試採空清單，真實匯出由 ExportTradeJournalTests 驗證。
    /// </summary>
    private class EmptyDailyRepository : IDailySummaryRepository
    {
        public Task<IReadOnlyList<DailySummaryDataModel>> GetAllByUserAsync(
            long userId, CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<DailySummaryDataModel>>([]);

        public Task<DailySummaryDataModel?> GetAsync(
            long userId, DateOnly date, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();

        public Task UpsertAsync(DailySummaryDataModel summary, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();
    }

    /// <summary>
    /// 依 <c>userId</c> 過濾的設定 Repository 替身（模擬真實 SQL 的 user_id 條件）。
    /// </summary>
    private class TenantAwareSettingsRepository : ISettingsRepository
    {
        private static readonly PlatformDataModel[] AllPlatforms =
        [
            new() { UserId = ExportTestAuthHandler.CurrentUserId, Id = "u2-p1", Name = "Apex" },
            new() { UserId = ExportTestAuthHandler.OtherUserId, Id = "u1-p1", Name = "OtherUserPlatform" },
        ];

        private static readonly AccountDataModel[] AllAccounts =
        [
            new() { UserId = ExportTestAuthHandler.CurrentUserId, Id = "u2-a1", PlatformId = "u2-p1", Name = "A1", Stage = "Funded", Status = "Active" },
            new() { UserId = ExportTestAuthHandler.CurrentUserId, Id = "u2-a2", PlatformId = "u2-p1", Name = "A2", Stage = "Evaluation", Status = "Active" },
            new() { UserId = ExportTestAuthHandler.OtherUserId, Id = "u1-a1", PlatformId = "u1-p1", Name = "Leak", Stage = "Funded", Status = "Active" },
            // 刻意掛在使用者 2 的平台底下、但擁有者是使用者 1：唯有帳戶查詢自己帶 user_id
            // 才擋得住。少了這一列，帳戶過濾器壞掉會被平台過濾器遮住而測不出來。
            new() { UserId = ExportTestAuthHandler.OtherUserId, Id = "u1-a-crossmounted", PlatformId = "u2-p1", Name = "CrossMounted", Stage = "Funded", Status = "Active" },
        ];

        public Task<IReadOnlyList<PlatformDataModel>> GetPlatformsAsync(long userId, CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<PlatformDataModel>>(AllPlatforms.Where(p => p.UserId == userId).ToList());

        public Task<IReadOnlyList<AccountDataModel>> GetAccountsAsync(long userId, CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<AccountDataModel>>(AllAccounts.Where(a => a.UserId == userId).ToList());

        public Task<AccountDataModel?> GetAccountAsync(string id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(AllAccounts.FirstOrDefault(a => a.Id == id && a.UserId == userId));

        public Task<IReadOnlyList<string>> GetTagsAsync(long userId, CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<string>>(
                userId == ExportTestAuthHandler.CurrentUserId ? ["u2-tag"] : ["u1-tag"]);

        public Task<string?> GetDisciplineRulesAsync(long userId, CancellationToken cancellationToken = default)
            => Task.FromResult<string?>(
                userId == ExportTestAuthHandler.CurrentUserId ? "[\"user2 rule\"]" : "[\"user1 rule\"]");

        public Task<int> UpdateDisciplineRulesAsync(long userId, string rulesJson, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task<bool> PlatformExistsAsync(string id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(AllPlatforms.Any(p => p.Id == id && p.UserId == userId));

        public Task<bool> AccountExistsAsync(string id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(AllAccounts.Any(a => a.Id == id && a.UserId == userId));

        public Task<(int PlatformsDeleted, int JournalsDeleted)> DeletePlatformWithJournalsAsync(
            string id, long userId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task<int> UpdatePlatformNameAsync(string id, long userId, string name, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task<int> UpdateAccountAsync(AccountDataModel account, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task<(int AccountsDeleted, int JournalsDeleted)> DeleteAccountWithJournalsAsync(
            string id, long userId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task<bool> InsertTagAsync(long userId, string name, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task<int> DeleteTagAsync(long userId, string name, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task InsertPlatformAsync(PlatformDataModel platform, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task InsertAccountAsync(AccountDataModel account, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");
    }

    /// <summary>
    /// 依 <c>userId</c> 與 <c>accountIds</c> 過濾的交易 Repository 替身。
    /// </summary>
    private class TenantAwareTradeRepository : ITradeRepository
    {
        private static readonly TradeDataModel[] All =
        [
            new() { Id = 1, UserId = ExportTestAuthHandler.CurrentUserId, AccountId = "u2-a1", Symbol = "U2MNQ", Side = "Long", TradedOn = new DateOnly(2026, 7, 1), Notes = "我自己的備註：這筆追高了", Tags = [] },
            new() { Id = 2, UserId = ExportTestAuthHandler.CurrentUserId, AccountId = "u2-a2", Symbol = "U2MES", Side = "Short", TradedOn = new DateOnly(2026, 7, 2), Tags = [] },
            new() { Id = 3, UserId = ExportTestAuthHandler.OtherUserId, AccountId = "u1-a1", Symbol = "U1LEAK", Side = "Long", TradedOn = new DateOnly(2026, 7, 3), Notes = "別人的私密備註", Tags = [] },
            // 刻意掛在使用者 2 的帳戶底下、但擁有者是使用者 1。帳戶清單過濾器擋不掉它，
            // 唯有交易查詢自己帶 user_id 才擋得住——少了這一列，user 過濾器壞掉會被
            // 帳戶過濾器遮住而測不出來（已用 mutation 驗證過這個遮蔽效應真的存在）。
            new() { Id = 4, UserId = ExportTestAuthHandler.OtherUserId, AccountId = "u2-a1", Symbol = "U1CROSS", Side = "Long", TradedOn = new DateOnly(2026, 7, 4), Notes = "別人的跨掛備註", Tags = [] },
        ];

        public Task<IReadOnlyList<TradeDataModel>> GetByAccountsAsync(
            TradeQueryCondition condition, CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<TradeDataModel>>(
                All.Where(t => t.UserId == condition.UserId
                               && condition.AccountIds.Contains(t.AccountId)).ToList());

        public Task<long> InsertAsync(TradeDataModel trade, CancellationToken cancellationToken = default, Guid? requestId = null)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task<int> InsertManyAsync(IReadOnlyList<TradeDataModel> trades, CancellationToken cancellationToken = default, Guid? requestId = null)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task<int> UpdateAsync(TradeDataModel trade, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task<TradeDataModel?> GetByIdAsync(long id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(All.FirstOrDefault(t => t.Id == id && t.UserId == userId));

        public Task<int> DeleteAsync(long id, long userId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

                public Task<(decimal? AverageLoss, int LosingTradeCount)> GetAverageLossAsync(
            long userId, CancellationToken cancellationToken = default)
            => Task.FromResult<(decimal?, int)>((null, 0));

        public Task<(int TradesDeleted, bool HadTradeJournal, int FrozenCopiesDeleted)> DeleteWithJournalAsync(
            long id, long userId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應刪除。");

        public Task<bool> ExistsForAccountAsync(long userId, string accountId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應查詢刪除保護。");

        public Task<bool> ExistsForPlatformAsync(long userId, string platformId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應查詢刪除保護。");
    }

    /// <summary>
    /// 依 <c>userId</c> 過濾的交易筆記 Repository 替身（模擬 <c>trade_journals</c> join <c>trades</c> 兩邊帶 user_id；
    /// 真實 SQL 的租戶條件另由 <see cref="ExportTradeJournalTests"/> 在真實資料庫上以 mutation 驗證）。
    /// </summary>
    private class TenantAwareTradeJournalRepository : ITradeJournalRepository
    {
        private static readonly (long UserId, TradeJournalListItemDataModel Row)[] All =
        [
            (ExportTestAuthHandler.CurrentUserId, new TradeJournalListItemDataModel
            {
                TradeId = 1,
                AccountId = "u2-a1",
                Symbol = "U2MNQ",
                TradedOn = new DateOnly(2026, 7, 1),
                Notes = LongNotes,
                Emotions = [],
                Mistakes = "[]",
            }),
            (ExportTestAuthHandler.OtherUserId, new TradeJournalListItemDataModel
            {
                TradeId = 3,
                AccountId = "u1-a1",
                Symbol = "U1LEAK",
                TradedOn = new DateOnly(2026, 7, 3),
                Notes = "<p>其他使用者的私密日記</p>",
                Emotions = [],
                Mistakes = "[]",
            }),
        ];

        public Task<TradeJournalDataModel?> GetAsync(
            TradeJournalCondition condition, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應讀單筆筆記。");

        public Task<int> UpsertAsync(TradeJournalDataModel journal, CancellationToken cancellationToken = default)
            => throw new NotSupportedException("匯出流程不應寫入。");

        public Task<IReadOnlyList<TradeJournalListItemDataModel>> GetAllByUserAsync(
            long userId, CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<TradeJournalListItemDataModel>>(
                All.Where(j => j.UserId == userId).Select(j => j.Row).ToList());
    }

    private class ExportResponse
    {
        [JsonPropertyName("settings")]
        public SettingsResponse Settings { get; set; } = new();

        [JsonPropertyName("trades")]
        public List<TradeResponse> Trades { get; set; } = [];

        [JsonPropertyName("journals")]
        public List<JournalResponse> Journals { get; set; } = [];

        [JsonPropertyName("disciplineRules")]
        public string DisciplineRules { get; set; } = string.Empty;
    }

    private class SettingsResponse
    {
        [JsonPropertyName("platforms")]
        public List<PlatformResponse> Platforms { get; set; } = [];
    }

    private class PlatformResponse
    {
        [JsonPropertyName("id")]
        public string Id { get; set; } = string.Empty;

        [JsonPropertyName("accounts")]
        public List<AccountResponse> Accounts { get; set; } = [];
    }

    private class AccountResponse
    {
        [JsonPropertyName("id")]
        public string Id { get; set; } = string.Empty;
    }

    private class TradeResponse
    {
        [JsonPropertyName("id")]
        public string Id { get; set; } = string.Empty;

        [JsonPropertyName("accountId")]
        public string AccountId { get; set; } = string.Empty;

        [JsonPropertyName("sym")]
        public string Sym { get; set; } = string.Empty;

        [JsonPropertyName("notes")]
        public string? Notes { get; set; }
    }

    private class JournalResponse
    {
        [JsonPropertyName("tradeId")]
        public string TradeId { get; set; } = string.Empty;

        [JsonPropertyName("accountId")]
        public string AccountId { get; set; } = string.Empty;

        [JsonPropertyName("notes")]
        public string Notes { get; set; } = string.Empty;
    }
}
