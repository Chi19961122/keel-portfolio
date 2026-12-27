using System.Net;
using System.Net.Http.Json;
using System.Text.RegularExpressions;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Api.Validators;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Data;
using Chi.TradeLog.Repositories.Journal;
using Chi.TradeLog.Tests.TestAuth;
using Dapper;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 逐筆交易筆記端點（<c>GET/PUT /api/journal/trades/{tradeId}</c>、<c>GET /api/journal/trades</c>）與
/// 刪交易清除凍結副本的端到端測試（**需要真實 PostgreSQL，且已套用 Migration 0029**）。
/// <para>
/// <b>為什麼要打完整 HTTP ＋ 真實資料庫</b>：歸屬的正確性同時在 SQL（單一語句帶 user_id、upsert 形狀）
/// 與 Controller 的狀態碼對應；oracle 檢查要比對的是**實際回應 body**。替身只能驗到「我寫的假
/// repository 照我想的方式回答」。每條會改到資料的測試都直接查資料庫，不只斷言回應。
/// </para>
/// <para>
/// 測試自建並清掉自己的資料（使用者 email 前綴 <c>tj-itest-</c>；刪使用者即 cascade 清空）。
/// </para>
/// </summary>
public class TradeJournalEndpointTests : IDisposable
{
    private const string ConnectionStringVariable = RequiresTestDatabaseFactAttribute.ConnectionStringVariable;

    private LedgerApiFactory? _apiFactory;

    public TradeJournalEndpointTests()
    {
        SqlMapper.AddTypeHandler(new DateOnlyTypeHandler());
    }

    /// <summary>
    /// 釋放測試期間建立的應用程式實例（僅在真的跑過測試時才會有）。
    /// </summary>
    public void Dispose()
    {
        _apiFactory?.Dispose();
        GC.SuppressFinalize(this);
    }

    /// <summary>
    /// 提醒依登入者、帳戶與交易日篩選，同日同商品中只排除已有筆記的那一筆。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task MissingJournal_OnlyRequestedAccountsAndDay_ExcludesWrittenTrade()
    {
        var db = CreateFactory();
        Fixture? me = null;
        Fixture? other = null;
        try
        {
            me = await SeedAsync(db);
            other = await SeedAsync(db);
            var day = new DateOnly(2026, 11, 7);
            var first = await InsertTradeAsync(db, me.UserId, me.AccountId, "NQ", day);
            var written = await InsertTradeAsync(db, me.UserId, me.AccountId, "NQ", day);
            var last = await InsertTradeAsync(db, me.UserId, me.AccountId, "ES", day);
            await InsertTradeAsync(db, me.UserId, me.AccountId, "NQ", day.AddDays(-1));
            await InsertTradeAsync(db, other.UserId, other.AccountId, "NQ", day);
            (await PutJournalAsync(me.UserId, written, JournalBody("<p>已檢討</p>")))
                .StatusCode.Should().Be(HttpStatusCode.NoContent);

            const string path = "/api/trades/missing-journal/2026-11-07";
            var accounts = $"?accountIds={me.AccountId}&accountIds={other.AccountId}";
            var result = await SendAsync(me.UserId, HttpMethod.Get, path + accounts);
            result.StatusCode.Should().Be(HttpStatusCode.OK);
            var missing = await result.Content.ReadFromJsonAsync<TradeViewModel[]>();
            missing!.Select(trade => trade.Id).Should().Equal(last.ToString(), first.ToString());

            var outside = await SendAsync(me.UserId, HttpMethod.Get, $"{path}?accountIds={other.AccountId}");
            (await outside.Content.ReadFromJsonAsync<TradeViewModel[]>()).Should().BeEmpty();
            var all = await SendAsync(me.UserId, HttpMethod.Get, "/api/trades" + accounts);
            (await all.Content.ReadFromJsonAsync<TradeViewModel[]>()).Should().HaveCount(4);
        }
        finally
        {
            await CleanupAsync(db, me);
            await CleanupAsync(db, other);
        }
    }

    // ---------------------------------------------------------------------
    // 歸屬／oracle（計畫設計 3、4）
    // ---------------------------------------------------------------------

    /// <summary>
    /// B 讀 A 的交易筆記 → 404，且與「不存在的交易 id」「B 自己尚無筆記的交易」的回應**逐字相同**。
    /// <para>
    /// <c>trade_id</c> 循序可枚舉，任何差異（狀態碼、訊息、body 長度）都會讓端點成為
    /// 「這個 id 是不是別人的交易／有沒有筆記」的 oracle。
    /// mutation 驗證：拿掉 Repository GET 的 <c>user_id</c> 條件，B 會讀到 A 的筆記（200）→ 本測試紅。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeJournal_GetOthersTrade_Returns404_IdenticalToMissing()
    {
        var db = CreateFactory();
        Fixture? a = null;
        Fixture? b = null;
        try
        {
            a = await SeedAsync(db);
            b = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeA = await InsertTradeAsync(db, a.UserId, a.AccountId, "MNQ", date);
            var tradeB = await InsertTradeAsync(db, b.UserId, b.AccountId, "MNQ", date);
            (await PutJournalAsync(a.UserId, tradeA, JournalBody("<p>A 的私人筆記</p>")))
                .StatusCode.Should().Be(HttpStatusCode.NoContent, "前置：A 的交易已有筆記");

            var others = await GetJournalAsync(b.UserId, tradeA);
            var missing = await GetJournalAsync(b.UserId, long.MaxValue);
            var ownWithoutNote = await GetJournalAsync(b.UserId, tradeB);

            others.StatusCode.Should().Be(HttpStatusCode.NotFound);
            missing.StatusCode.Should().Be(HttpStatusCode.NotFound);
            ownWithoutNote.StatusCode.Should().Be(HttpStatusCode.NotFound);

            var othersBody = MaskTraceId(await others.Content.ReadAsStringAsync());
            othersBody.Should().Be(MaskTraceId(await missing.Content.ReadAsStringAsync()));
            othersBody.Should().Be(MaskTraceId(await ownWithoutNote.Content.ReadAsStringAsync()));
            // 先確認遮蔽後仍是有內容的 404，否則「兩個空字串相等」也會通過。
            othersBody.Should().Contain("404");
            othersBody.Should().NotContain("A 的私人筆記");
        }
        finally
        {
            await CleanupAsync(db, a);
            await CleanupAsync(db, b);
        }
    }

    /// <summary>
    /// B 寫 A 的交易筆記（A **已有**筆記）→ 404，且 A 的內容逐字不變、列的 user_id 仍是 A。
    /// <para>
    /// 此形狀走 upsert 的 <c>ON CONFLICT DO UPDATE</c> 分支——複合外鍵在這個分支**不會**被檢查，
    /// 擋住它的是 SELECT 的 <c>t.user_id = @UserId</c>（主防線）與 DO UPDATE 的 WHERE（備援）。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeJournal_PutOthersTrade_Returns404_AndLeavesOwnerContentIntact()
    {
        var db = CreateFactory();
        Fixture? a = null;
        Fixture? b = null;
        try
        {
            a = await SeedAsync(db);
            b = await SeedAsync(db);
            var tradeA = await InsertTradeAsync(db, a.UserId, a.AccountId, "MES", new DateOnly(2026, 7, 21));
            (await PutJournalAsync(a.UserId, tradeA, JournalBody("<p>A 原本的筆記</p>", "Calm")))
                .StatusCode.Should().Be(HttpStatusCode.NoContent);

            var response = await PutJournalAsync(b.UserId, tradeA, JournalBody("<p>B 想覆寫</p>", "FOMO"));

            response.StatusCode.Should().Be(HttpStatusCode.NotFound);
            var row = await GetTradeJournalRowAsync(db, tradeA);
            row.Should().NotBeNull();
            row!.UserId.Should().Be(a.UserId, "歸屬不得被任何寫入改掉");
            row.Notes.Should().Be("<p>A 原本的筆記</p>", "被拒絕的寫入不得留下任何內容");
            row.Emotions.Should().Equal("Calm");
        }
        finally
        {
            await CleanupAsync(db, a);
            await CleanupAsync(db, b);
        }
    }

    /// <summary>
    /// B 寫 A 的交易筆記（A **尚無**筆記）→ 404，且沒有任何列被建立。
    /// <para>
    /// mutation 驗證：拿掉 upsert SELECT 的 <c>t.user_id = @UserId</c>（WHERE 保留）時，這個形狀會
    /// 走 INSERT 分支撞複合外鍵（23503）→ 500，本測試紅。A 已有筆記的形狀擋不住此 mutant
    /// （DO UPDATE 的 WHERE 備援會擋下），所以這條必須獨立存在。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeJournal_PutOthersTrade_WithoutExistingNote_Returns404()
    {
        var db = CreateFactory();
        Fixture? a = null;
        Fixture? b = null;
        try
        {
            a = await SeedAsync(db);
            b = await SeedAsync(db);
            var tradeA = await InsertTradeAsync(db, a.UserId, a.AccountId, "MGC", new DateOnly(2026, 7, 22));

            var others = await PutJournalAsync(b.UserId, tradeA, JournalBody("<p>B 想寫進 A 的交易</p>"));
            var missing = await PutJournalAsync(b.UserId, long.MaxValue, JournalBody("<p>B 想寫進 A 的交易</p>"));

            others.StatusCode.Should().Be(HttpStatusCode.NotFound);
            MaskTraceId(await others.Content.ReadAsStringAsync())
                .Should().Be(MaskTraceId(await missing.Content.ReadAsStringAsync()), "別人的與不存在的必須逐字相同");
            (await GetTradeJournalRowAsync(db, tradeA)).Should().BeNull("被拒絕的寫入不得建立任何列");
        }
        finally
        {
            await CleanupAsync(db, a);
            await CleanupAsync(db, b);
        }
    }

    // ---------------------------------------------------------------------
    // 正常路徑
    // ---------------------------------------------------------------------

    /// <summary>
    /// 自己的交易：PUT → 204、GET → 200 讀回同一份內容；notes 落庫前已消毒（SVG data URI 被拔掉 src）。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeJournal_PutThenGet_OwnTrade_RoundTripsSanitizedContent()
    {
        var db = CreateFactory();
        Fixture? me = null;
        try
        {
            me = await SeedAsync(db);
            var tradeId = await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", new DateOnly(2026, 7, 23));
            var notes = "<p>ok</p><script>alert(1)</script><img src=\"data:image/svg+xml;base64,PHN2Zz4=\">";

            var put = await PutJournalAsync(me.UserId, tradeId, JournalBody(notes, "Confident"));
            var get = await GetJournalAsync(me.UserId, tradeId);

            put.StatusCode.Should().Be(HttpStatusCode.NoContent);
            get.StatusCode.Should().Be(HttpStatusCode.OK);
            var body = await get.Content.ReadFromJsonAsync<JournalResponse>();
            body!.TradeId.Should().Be(tradeId.ToString());
            body.Notes.Should().Be("<p>ok</p><img>", "腳本與 SVG data URI 必須在落庫前被消毒");
            body.Emotions.Should().Equal("Confident");
            body.Mistakes.Should().ContainSingle().Which.Label.Should().Be("Chased entry");
            (await GetTradeJournalRowAsync(db, tradeId))!.Notes.Should().Be("<p>ok</p><img>");
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    /// <summary>
    /// 清單仍輕量，額外讀取只回傳超過摘要長度的本人純文字，逐筆再以帳戶限縮。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task JournalText_ReturnsOnlyLongOwnVisibleTextWithinScope()
    {
        var db = CreateFactory();
        Fixture? me = null;
        Fixture? other = null;
        try
        {
            me = await SeedAsync(db);
            other = await SeedAsync(db);
            var date = new DateOnly(2026, 12, 9);
            var mine = await InsertTradeAsync(db, me.UserId, me.AccountId, "NQ", date);
            var shortEntry = await InsertTradeAsync(db, me.UserId, me.AccountId, "MES", date);
            var another = await InsertTradeAsync(db, other.UserId, other.AccountId, "NQ", date);
            var prefix = new string('字', 139);
            var text = prefix + "📈 價格 & 成交量";
            var html = $"<p>{prefix}📈</p><img src=\"data:image/png;base64,AAAA\"><p>價格 &amp; 成交量</p>";
            await PutJournalAsync(me.UserId, mine, JournalBody(html));
            await PutJournalAsync(me.UserId, shortEntry, JournalBody("<p>短文</p>"));
            await PutJournalAsync(other.UserId, another, JournalBody($"{prefix}隱私"));

            var list = await SendAsync(me.UserId, HttpMethod.Get, "/api/journal/trades");
            var entries = await list.Content.ReadFromJsonAsync<List<SummaryResponse>>();
            entries!.Single(e => e.TradeId == mine.ToString()).NoteTruncated.Should().BeTrue();
            entries!.Single(e => e.TradeId == shortEntry.ToString()).NoteTruncated.Should().BeFalse();
            (await list.Content.ReadAsStringAsync()).Should().NotContain("base64");

            const string path = "/api/journal/text/trades";
            var scope = $"?accountIds={me.AccountId}&accountIds={other.AccountId}";
            var result = await SendAsync(me.UserId, HttpMethod.Get, path + scope);
            result.StatusCode.Should().Be(HttpStatusCode.OK);
            result.Headers.CacheControl?.NoStore.Should().BeTrue();
            var texts = await result.Content.ReadFromJsonAsync<Dictionary<string, string>>();
            texts.Should().ContainSingle().Which.Should().Be(new KeyValuePair<string, string>(mine.ToString(), text));
            var outside = await SendAsync(me.UserId, HttpMethod.Get, $"{path}?accountIds={other.AccountId}");
            (await outside.Content.ReadFromJsonAsync<Dictionary<string, string>>()).Should().BeEmpty();
            (await SendAsync(me.UserId, HttpMethod.Get, path)).StatusCode.Should().Be(HttpStatusCode.BadRequest);

            const string daily = "/api/journal/daily";
            var day = daily + "/2026-12-12";
            (await SendAsync(me.UserId, HttpMethod.Put, day, new() { ["notes"] = html }))
                .StatusCode.Should().Be(HttpStatusCode.NoContent);
            await SendAsync(me.UserId, HttpMethod.Put, daily + "/2026-12-13", new() { ["notes"] = "短文" });
            await SendAsync(other.UserId, HttpMethod.Put, day, new() { ["notes"] = prefix + "他人總結" });
            var summaries = await SendAsync(me.UserId, HttpMethod.Get, daily);
            var flags = await summaries.Content.ReadFromJsonAsync<List<SummaryResponse>>();
            flags!.Select(e => e.NoteTruncated).Should().Equal(false, true);

            var dailyResult = await SendAsync(me.UserId, HttpMethod.Get, "/api/journal/text/daily");
            dailyResult.StatusCode.Should().Be(HttpStatusCode.OK);
            var dailyTexts = await dailyResult.Content.ReadFromJsonAsync<Dictionary<string, string>>();
            dailyTexts.Should().ContainSingle().Which.Should().Be(new KeyValuePair<string, string>("2026-12-12", text));
        }
        finally
        {
            await CleanupAsync(db, me);
            await CleanupAsync(db, other);
        }
    }

    /// <summary>
    /// <c>GET /api/journal/trades</c> 只回自己的筆記；帳戶／商品／日期由交易導出，tradeId 為字串。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeJournal_GetAll_ReturnsOnlyOwnNotes_WithTradeDerivedKey()
    {
        var db = CreateFactory();
        Fixture? me = null;
        Fixture? other = null;
        try
        {
            me = await SeedAsync(db);
            other = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 24);
            var mine = await InsertTradeAsync(db, me.UserId, me.AccountId, "MYM", date);
            var theirs = await InsertTradeAsync(db, other.UserId, other.AccountId, "MYM", date);
            await PutJournalAsync(me.UserId, mine, JournalBody("""
                <p>我的</p><img src="data:image/jpeg;base64,AAAA"><img alt="圖" src="data:image/png;base64,BBBB">
                <img src="https://example.invalid/not-stored"><img>
                """));
            await PutJournalAsync(other.UserId, theirs, JournalBody("<p>別人的</p>"));

            var response = await SendAsync(me.UserId, HttpMethod.Get, "/api/journal/trades");

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            var list = await response.Content.ReadFromJsonAsync<List<SummaryResponse>>();
            list.Should().ContainSingle();
            list![0].TradeId.Should().Be(mine.ToString());
            list[0].AccountId.Should().Be(me.AccountId);
            list[0].Symbol.Should().Be("MYM");
            list[0].Date.Should().Be("2026-07-24");
            list[0].NoteSnippet.Should().Be("我的");
            list[0].ScreenshotCount.Should().Be(2);
            var payload = await response.Content.ReadAsStringAsync();
            payload.Should().NotContain("base64").And.NotContain("\"notes\"");
        }
        finally
        {
            await CleanupAsync(db, me);
            await CleanupAsync(db, other);
        }
    }

    /// <summary>
    /// notes 長度 = 上限 + 1 → 400（沿用 <see cref="JournalLimits.NotesMaxLength"/>），且不寫入。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeJournal_Put_NotesOverLimit_Returns400()
    {
        var db = CreateFactory();
        Fixture? me = null;
        try
        {
            me = await SeedAsync(db);
            var tradeId = await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", new DateOnly(2026, 7, 25));

            var response = await PutJournalAsync(
                me.UserId, tradeId, JournalBody(new string('x', JournalLimits.NotesMaxLength + 1)));

            response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
            (await GetTradeJournalRowAsync(db, tradeId)).Should().BeNull();
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    // ---------------------------------------------------------------------
    // 刪交易清除凍結副本（計畫 F4b）
    // ---------------------------------------------------------------------

    /// <summary>
    /// 同鍵 3 筆交易、刪掉承接舊日記的 MIN(id) 那筆 → 該列凍結副本（<c>journal_entries</c>）= 0；
    /// **且**同一使用者其他交易承接的副本、同鍵其他兩筆交易都還在。
    /// <para>
    /// 舊的鍵比對機制在這個形狀會漏刪（同鍵還有交易就不刪）。
    /// mutation 驗證：拿掉清除語句的 <c>source_journal_entry_id</c> 條件（退化為刪該使用者全部副本），
    /// 「其他副本仍存在」的斷言會紅——只斷言「承接的副本 = 0」抓不到這個 mutant。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeDelete_RemovesFrozenCopy_MinIdWithSiblings()
    {
        var db = CreateFactory();
        Fixture? me = null;
        try
        {
            me = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var t1 = await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", date);
            var t2 = await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", date);
            var t3 = await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", date);
            var copiedJournal = await InsertJournalAsync(db, me.UserId, me.AccountId, "MNQ", date);
            // 同一使用者另一把鍵：它的副本不得被波及。
            var otherTrade = await InsertTradeAsync(db, me.UserId, me.AccountId, "MES", date);
            var otherJournal = await InsertJournalAsync(db, me.UserId, me.AccountId, "MES", date);
            await BackfillAsync(db, me.UserId);
            (await GetSourceJournalIdAsync(db, t1)).Should().Be(copiedJournal, "前置：MIN(id) 承接舊日記");

            var response = await SendAsync(me.UserId, HttpMethod.Delete, $"/api/trades/{t1}");

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            (await response.Content.ReadAsStringAsync()).Should().Contain("\"journalDeleted\":true");
            (await JournalEntryExistsAsync(db, copiedJournal)).Should().BeFalse("承接的凍結副本必須一併清除");
            (await GetTradeJournalRowAsync(db, t1)).Should().BeNull("交易筆記由外鍵 cascade 帶走");

            (await JournalEntryExistsAsync(db, otherJournal)).Should().BeTrue("同一使用者其他交易承接的副本不得被波及");
            (await GetSourceJournalIdAsync(db, otherTrade)).Should().Be(otherJournal);
            (await TradeExistsAsync(db, t2)).Should().BeTrue("同鍵其他交易不得被刪");
            (await TradeExistsAsync(db, t3)).Should().BeTrue("同鍵其他交易不得被刪");
            (await GetTradeJournalRowAsync(db, t2)).Should().BeNull("同鍵其他交易本來就從空白開始");
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    /// <summary>
    /// 承接舊日記的那筆交易**改過日期**後再刪 → 該列凍結副本仍被清除。
    /// <para>
    /// 形狀：同鍵兩筆、MIN(id) 承接；改 MIN(id) 那筆的日期時，舊鍵仍有另一筆交易，舊日記留在舊鍵不動。
    /// 舊的鍵比對機制以「刪除時的新鍵」比對，找不到日記而漏刪；新機制以 <c>source_journal_entry_id</c> 精準清除。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeDelete_RemovesFrozenCopy_AfterDateEdit()
    {
        var db = CreateFactory();
        Fixture? me = null;
        try
        {
            me = await SeedAsync(db);
            var oldDate = new DateOnly(2026, 7, 20);
            var newDate = new DateOnly(2026, 7, 27);
            var t1 = await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", oldDate);
            var t2 = await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", oldDate);
            var copiedJournal = await InsertJournalAsync(db, me.UserId, me.AccountId, "MNQ", oldDate);
            await BackfillAsync(db, me.UserId);

            var edit = await SendAsync(me.UserId, HttpMethod.Put, $"/api/trades/{t1}", TradeBody("MNQ", newDate));
            edit.StatusCode.Should().Be(HttpStatusCode.OK, "前置：改日期成功");
            (await JournalEntryExistsAsync(db, copiedJournal)).Should().BeTrue("前置：舊日記留在舊鍵");

            var response = await SendAsync(me.UserId, HttpMethod.Delete, $"/api/trades/{t1}");

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            (await JournalEntryExistsAsync(db, copiedJournal)).Should().BeFalse("改過日期的交易被刪時，它承接的副本仍須清除");
            (await TradeExistsAsync(db, t2)).Should().BeTrue();
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    /// <summary>
    /// 承接的筆記被編輯過（PUT 走 DO UPDATE）後，<c>source_journal_entry_id</c> 必須保留——
    /// 否則之後刪交易就清不到凍結副本。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeJournal_UpdatingBackfilledNote_KeepsSourceLink()
    {
        var db = CreateFactory();
        Fixture? me = null;
        try
        {
            me = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeId = await InsertTradeAsync(db, me.UserId, me.AccountId, "MCL", date);
            var copiedJournal = await InsertJournalAsync(db, me.UserId, me.AccountId, "MCL", date);
            await BackfillAsync(db, me.UserId);

            (await PutJournalAsync(me.UserId, tradeId, JournalBody("<p>改寫後</p>")))
                .StatusCode.Should().Be(HttpStatusCode.NoContent);

            (await GetSourceJournalIdAsync(db, tradeId)).Should().Be(copiedJournal);
            (await GetTradeJournalRowAsync(db, tradeId))!.Notes.Should().Be("<p>改寫後</p>");
            (await SendAsync(me.UserId, HttpMethod.Delete, $"/api/trades/{tradeId}"))
                .StatusCode.Should().Be(HttpStatusCode.OK);
            (await JournalEntryExistsAsync(db, copiedJournal)).Should().BeFalse();
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    /// <summary>
    /// B 刪 A 的交易 → 404；A 的交易、交易筆記、凍結副本全部保留。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeDelete_OthersTrade_Returns404_FrozenCopyKept()
    {
        var db = CreateFactory();
        Fixture? a = null;
        Fixture? b = null;
        try
        {
            a = await SeedAsync(db);
            b = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            var tradeA = await InsertTradeAsync(db, a.UserId, a.AccountId, "MNQ", date);
            var journalA = await InsertJournalAsync(db, a.UserId, a.AccountId, "MNQ", date);
            await BackfillAsync(db, a.UserId);

            var response = await SendAsync(b.UserId, HttpMethod.Delete, $"/api/trades/{tradeA}");

            response.StatusCode.Should().Be(HttpStatusCode.NotFound);
            (await TradeExistsAsync(db, tradeA)).Should().BeTrue();
            (await JournalEntryExistsAsync(db, journalA)).Should().BeTrue("別人刪不到的交易，其凍結副本不得被清除");
            (await GetSourceJournalIdAsync(db, tradeA)).Should().Be(journalA);
        }
        finally
        {
            await CleanupAsync(db, a);
            await CleanupAsync(db, b);
        }
    }

    // ---------------------------------------------------------------------
    // journalDeleted 語意（計畫 S2：「這筆交易刪除前，trade_journals 有沒有一列」）
    // ---------------------------------------------------------------------

    /// <summary>
    /// 有筆記（0029 之後經新端點寫入、**沒有** <c>source_journal_entry_id</c>）的交易被刪 →
    /// <c>journalDeleted: true</c>，且該列確實被 cascade 帶走。
    /// <para>
    /// 這是區分新舊語意的關鍵形狀：凍結表沒有這篇的副本（清除列數 = 0），以清除列數判斷的舊實作
    /// 會回 <c>false</c>——說「筆記還在」，實際已被刪。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeDelete_JournalDeletedTrue_WhenTradeHasNewlyWrittenNote()
    {
        var db = CreateFactory();
        Fixture? me = null;
        try
        {
            me = await SeedAsync(db);
            var tradeId = await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", new DateOnly(2026, 7, 28));
            (await PutJournalAsync(me.UserId, tradeId, JournalBody("<p>新寫的筆記</p>")))
                .StatusCode.Should().Be(HttpStatusCode.NoContent);
            (await GetSourceJournalIdAsync(db, tradeId)).Should().BeNull("前置：新寫入的筆記沒有凍結副本連結");

            var response = await SendAsync(me.UserId, HttpMethod.Delete, $"/api/trades/{tradeId}");

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            (await response.Content.ReadAsStringAsync()).Should().Be("{\"journalDeleted\":true}");
            (await GetTradeJournalRowAsync(db, tradeId)).Should().BeNull("筆記由外鍵 cascade 一併刪除");
            (await TradeExistsAsync(db, tradeId)).Should().BeFalse();
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    /// <summary>
    /// 沒有筆記的交易被刪 → <c>journalDeleted: false</c>。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeDelete_JournalDeletedFalse_WhenTradeHasNoNote()
    {
        var db = CreateFactory();
        Fixture? me = null;
        try
        {
            me = await SeedAsync(db);
            var tradeId = await InsertTradeAsync(db, me.UserId, me.AccountId, "MES", new DateOnly(2026, 7, 28));

            var response = await SendAsync(me.UserId, HttpMethod.Delete, $"/api/trades/{tradeId}");

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            (await response.Content.ReadAsStringAsync()).Should().Be("{\"journalDeleted\":false}");
            (await TradeExistsAsync(db, tradeId)).Should().BeFalse();
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    /// <summary>
    /// 同鍵（同帳戶／商品／日）**其他**交易有筆記、被刪的這筆沒有 → <c>journalDeleted: false</c>，
    /// 且兄弟交易的筆記逐字保留（以「同鍵有沒有筆記」判斷的實作會誤回 true，或誤刪兄弟的筆記）。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeDelete_JournalDeletedFalse_WhenOnlySameKeySiblingHasNote()
    {
        var db = CreateFactory();
        Fixture? me = null;
        try
        {
            me = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 28);
            var sibling = await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", date);
            var target = await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", date);
            (await PutJournalAsync(me.UserId, sibling, JournalBody("<p>兄弟交易的筆記</p>", "Calm")))
                .StatusCode.Should().Be(HttpStatusCode.NoContent);

            var response = await SendAsync(me.UserId, HttpMethod.Delete, $"/api/trades/{target}");

            response.StatusCode.Should().Be(HttpStatusCode.OK);
            (await response.Content.ReadAsStringAsync()).Should().Be("{\"journalDeleted\":false}");
            var siblingNote = await GetTradeJournalRowAsync(db, sibling);
            siblingNote.Should().NotBeNull("同鍵其他交易的筆記不得被連帶刪除");
            siblingNote!.Notes.Should().Be("<p>兄弟交易的筆記</p>");
            siblingNote.Emotions.Should().Equal("Calm");
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    /// <summary>
    /// 跨租戶：B 刪 A **有筆記**的交易 → 404，且回應與「不存在的交易 id」**逐字相同**（不帶 <c>journalDeleted</c>、
    /// 不洩漏該 id 有沒有筆記）；A 的交易與筆記完整保留。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeDelete_OthersTradeWithNote_Returns404_IdenticalToMissing_NoLeak()
    {
        var db = CreateFactory();
        Fixture? a = null;
        Fixture? b = null;
        try
        {
            a = await SeedAsync(db);
            b = await SeedAsync(db);
            var tradeA = await InsertTradeAsync(db, a.UserId, a.AccountId, "MNQ", new DateOnly(2026, 7, 28));
            (await PutJournalAsync(a.UserId, tradeA, JournalBody("<p>A 的私人筆記</p>")))
                .StatusCode.Should().Be(HttpStatusCode.NoContent);

            var others = await SendAsync(b.UserId, HttpMethod.Delete, $"/api/trades/{tradeA}");
            var missing = await SendAsync(b.UserId, HttpMethod.Delete, $"/api/trades/{long.MaxValue}");

            others.StatusCode.Should().Be(HttpStatusCode.NotFound);
            missing.StatusCode.Should().Be(HttpStatusCode.NotFound);
            var othersBody = MaskTraceId(await others.Content.ReadAsStringAsync());
            othersBody.Should().Be(MaskTraceId(await missing.Content.ReadAsStringAsync()));
            othersBody.Should().Contain("404", "先確認是有內容的 404，否則兩個空字串相等也會通過");
            othersBody.Should().NotContain("journalDeleted");
            othersBody.Should().NotContain("A 的私人筆記");

            (await TradeExistsAsync(db, tradeA)).Should().BeTrue("別人刪不到的交易不得被刪");
            (await GetTradeJournalRowAsync(db, tradeA))!.Notes.Should().Be("<p>A 的私人筆記</p>");
        }
        finally
        {
            await CleanupAsync(db, a);
            await CleanupAsync(db, b);
        }
    }

    // ---------------------------------------------------------------------
    // 舊「商品×日」端點已移除（計畫 S3、設計 7）
    // ---------------------------------------------------------------------

    /// <summary>
    /// 舊的 <c>GET /api/journal</c>、<c>GET /api/journal/all</c>、<c>PUT /api/journal</c> 已移除：
    /// 對它們送出**形狀完全正確**的請求一律 404（不是 405——那代表路徑仍被某個 action 認得；
    /// 也不是 200／204——那代表誤落入別的 action），且凍結表 <c>journal_entries</c> 的既有列逐字不變。
    /// <para>
    /// 凍結表的前提是「S3 後無人讀寫」：只要這三條任一條還活著，凍結表就會繼續被讀出或覆寫，
    /// 刪交易時以 <c>source_journal_entry_id</c> 精準清除的機制也會被繞過。
    /// </para>
    /// <para>
    /// 註：測試環境沒有 <c>wwwroot/index.html</c>，SPA fallback 未啟用；在啟用通用 SPA fallback 的測試主機上，
    /// 未匹配的 GET 會落到 <c>MapFallbackToFile</c> 回 index.html，這是既有行為、與本端點無關。
    /// </para>
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task LegacyJournalRoutes_AreRemoved_Return404_AndFrozenTableUntouched()
    {
        var db = CreateFactory();
        Fixture? me = null;
        try
        {
            me = await SeedAsync(db);
            var date = new DateOnly(2026, 7, 20);
            await InsertTradeAsync(db, me.UserId, me.AccountId, "MNQ", date);
            var journalId = await InsertJournalAsync(db, me.UserId, me.AccountId, "MNQ", date);

            var getOne = await SendAsync(
                me.UserId, HttpMethod.Get, $"/api/journal?accountId={me.AccountId}&symbol=MNQ&date=2026-07-20");
            var getAll = await SendAsync(me.UserId, HttpMethod.Get, "/api/journal/all");
            var put = await SendAsync(me.UserId, HttpMethod.Put, "/api/journal", new Dictionary<string, object?>
            {
                ["accountId"] = me.AccountId,
                ["symbol"] = "MNQ",
                ["date"] = "2026-07-20",
                ["notes"] = "<p>不該寫進凍結表</p>",
                ["emotions"] = Array.Empty<string>(),
                ["mistakes"] = Array.Empty<object>(),
            });

            getOne.StatusCode.Should().Be(HttpStatusCode.NotFound);
            getAll.StatusCode.Should().Be(HttpStatusCode.NotFound);
            put.StatusCode.Should().Be(HttpStatusCode.NotFound);
            (await getOne.Content.ReadAsStringAsync()).Should().NotContain("舊日記", "舊端點不得再讀出凍結表內容");
            (await getAll.Content.ReadAsStringAsync()).Should().NotContain(me.AccountId);

            await using var connection = await db.CreateOpenConnectionAsync();
            var rows = (await connection.QueryAsync<string>(
                "SELECT notes FROM journal_entries WHERE user_id = @userId;", new { userId = me.UserId })).ToList();
            rows.Should().ContainSingle("舊 PUT 不得在凍結表多寫出新列")
                .Which.Should().Be("<p>舊日記</p>", "凍結表的既有列不得被舊 PUT 覆寫");
            (await JournalEntryExistsAsync(db, journalId)).Should().BeTrue();
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    // ---------------------------------------------------------------------
    // 基礎設施
    // ---------------------------------------------------------------------

    private static string MaskTraceId(string body)
        => Regex.Replace(body, "\"traceId\":\"[^\"]*\"", "\"traceId\":\"<masked>\"");

    private static Dictionary<string, object?> JournalBody(string notes, params string[] emotions)
        => new()
        {
            ["notes"] = notes,
            ["emotions"] = emotions,
            ["mistakes"] = new[] { new Dictionary<string, object?> { ["label"] = "Chased entry", ["checked"] = true } },
        };

    private static Dictionary<string, object?> TradeBody(string sym, DateOnly date)
        => new()
        {
            ["sym"] = sym,
            ["side"] = "Long",
            ["entry"] = 100m,
            ["exit"] = 110m,
            ["qty"] = 1,
            ["date"] = date.ToString("yyyy-MM-dd"),
            ["tags"] = Array.Empty<string>(),
        };

    private Task<HttpResponseMessage> GetJournalAsync(long userId, long tradeId)
        => SendAsync(userId, HttpMethod.Get, $"/api/journal/trades/{tradeId}");

    private Task<HttpResponseMessage> PutJournalAsync(long userId, long tradeId, Dictionary<string, object?> body)
        => SendAsync(userId, HttpMethod.Put, $"/api/journal/trades/{tradeId}", body);

    /// <summary>
    /// 以 <c>X-Test-User</c> 指定身分送出請求。
    /// </summary>
    private async Task<HttpResponseMessage> SendAsync(
        long userId, HttpMethod method, string path, Dictionary<string, object?>? body = null)
    {
        _apiFactory ??= new LedgerApiFactory();
        var client = _apiFactory.CreateClient();
        var request = new HttpRequestMessage(method, path);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }
        request.Headers.Add(HeaderUserTestAuthHandler.UserHeader, userId.ToString());
        return await client.SendAsync(request);
    }

    private static IDbConnectionFactory CreateFactory()
    {
        var connectionString = Environment.GetEnvironmentVariable(ConnectionStringVariable);
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException($"{ConnectionStringVariable} 未設定，但測試仍被執行。");
        }

        return new NpgsqlConnectionFactory(Options.Create(new DatabaseOptions { ConnectionString = connectionString }));
    }

    private static async Task<Fixture> SeedAsync(IDbConnectionFactory factory)
    {
        var suffix = Guid.NewGuid().ToString("N")[..8];
        await using var connection = await factory.CreateOpenConnectionAsync();

        var userId = await connection.ExecuteScalarAsync<long>(
            """
            INSERT INTO users (email, password_hash, display_name, is_admin)
            VALUES (@email, 'not-a-real-hash', 'Trade Journal Test', false)
            RETURNING id;
            """,
            new { email = $"tj-itest-{suffix}@example.invalid" });

        var platformId = $"tj-p-{suffix}";
        var accountId = $"tj-a-{suffix}";
        await connection.ExecuteAsync(
            "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'Trade Journal Firm');",
            new { userId, platformId });
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'Trade Journal Account', 50000, 'Funded', 'Active', DATE '2026-06-01');
            """,
            new { userId, accountId, platformId });

        return new Fixture(userId, accountId);
    }

    private static async Task<long> InsertTradeAsync(
        IDbConnectionFactory factory, long userId, string accountId, string symbol, DateOnly tradedOn)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<long>(
            """
            INSERT INTO trades
                (user_id, account_id, symbol, side, entry_price, exit_price, quantity, pnl, traded_on, tags)
            VALUES (@userId, @accountId, @symbol, 'Long', 100, 110, 1, 10, @tradedOn, '{}')
            RETURNING id;
            """,
            new { userId, accountId, symbol, tradedOn });
    }

    /// <summary>
    /// 插入一列舊日記（<c>journal_entries</c>），回傳其 id。
    /// </summary>
    private static async Task<long> InsertJournalAsync(
        IDbConnectionFactory factory, long userId, string accountId, string symbol, DateOnly entryDate)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<long>(
            """
            INSERT INTO journal_entries (user_id, account_id, symbol, entry_date, notes, emotions, mistakes, updated_at)
            VALUES (@userId, @accountId, @symbol, @entryDate, '<p>舊日記</p>', '{}', '[]', now())
            RETURNING id;
            """,
            new { userId, accountId, symbol, entryDate });
    }

    /// <summary>
    /// 對指定使用者跑正式的回填 SQL（與 Migration 0029 同一份），重現遷移後的資料形狀。
    /// </summary>
    private static async Task BackfillAsync(IDbConnectionFactory factory, params long[] userIds)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        TradeJournalBackfill.Run(connection, transaction: null, userIds);
    }

    private static async Task<TradeJournalRow?> GetTradeJournalRowAsync(IDbConnectionFactory factory, long tradeId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.QuerySingleOrDefaultAsync<TradeJournalRow>(
            "SELECT user_id AS UserId, notes AS Notes, emotions AS Emotions FROM trade_journals WHERE trade_id = @tradeId;",
            new { tradeId });
    }

    private static async Task<long?> GetSourceJournalIdAsync(IDbConnectionFactory factory, long tradeId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.QuerySingleOrDefaultAsync<long?>(
            "SELECT source_journal_entry_id FROM trade_journals WHERE trade_id = @tradeId;", new { tradeId });
    }

    private static async Task<bool> JournalEntryExistsAsync(IDbConnectionFactory factory, long journalId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<bool>(
            "SELECT EXISTS(SELECT 1 FROM journal_entries WHERE id = @journalId);", new { journalId });
    }

    private static async Task<bool> TradeExistsAsync(IDbConnectionFactory factory, long tradeId)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        return await connection.ExecuteScalarAsync<bool>(
            "SELECT EXISTS(SELECT 1 FROM trades WHERE id = @tradeId);", new { tradeId });
    }

    private static async Task CleanupAsync(IDbConnectionFactory factory, Fixture? fixture)
    {
        if (fixture is null)
        {
            return;
        }

        await using var connection = await factory.CreateOpenConnectionAsync();
        // 刪使用者即連鎖刪除其平台／帳戶／交易／交易筆記／舊日記／legacy。
        await connection.ExecuteAsync("DELETE FROM users WHERE id = @userId;", new { userId = fixture.UserId });
    }

    private record Fixture(long UserId, string AccountId);

    /// <summary>
    /// 直接查回來的 trade_journals 列。
    /// </summary>
    private class TradeJournalRow
    {
        public long UserId { get; init; }

        public string Notes { get; init; } = string.Empty;

        public string[] Emotions { get; init; } = [];
    }

    /// <summary>
    /// 單筆筆記回應（只取測試需要的欄位）。
    /// </summary>
    private class JournalResponse
    {
        public string TradeId { get; init; } = string.Empty;

        public string Notes { get; init; } = string.Empty;

        public List<string> Emotions { get; init; } = [];

        public List<MistakeResponse> Mistakes { get; init; } = [];
    }

    /// <summary>
    /// 錯誤檢討項目回應。
    /// </summary>
    private class MistakeResponse
    {
        public string Label { get; init; } = string.Empty;

        public bool Checked { get; init; }
    }

    /// <summary>
    /// 清單項目回應（只取測試需要的欄位；日期以字串比對序列化格式）。
    /// </summary>
    private class SummaryResponse
    {
        public string TradeId { get; init; } = string.Empty;

        public string AccountId { get; init; } = string.Empty;

        public string Symbol { get; init; } = string.Empty;

        public string Date { get; init; } = string.Empty;

        public string? NoteSnippet { get; init; }

        public int ScreenshotCount { get; init; }

        public bool NoteTruncated { get; init; }
    }
}
