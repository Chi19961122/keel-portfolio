using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Common.Text;
using Chi.TradeLog.Services.AiWrites;
using Chi.TradeLog.Services.DailySummary;
using Chi.TradeLog.Services.Journal;
using Chi.TradeLog.Services.Trades;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Mcp;

/// <summary>
/// MCP 第三階段的寫入規則：空白紀錄直接寫、修改既有內容要確認碼、確認碼綁定內容與時間、截圖警告、交易修改一律先預覽。
/// </summary>
public class AiWriteServiceTests
{
    private const long UserId = 5;
    private const long TradeId = 42;
    private const string Screenshot = "<img src=\"data:image/png;base64,iVBORw0KGgo=\">";

    private readonly FakeJournalService _journals = new();
    private readonly FakeDailySummaryService _summaries = new();
    private readonly FakeTradeService _trades = new();
    private readonly StubTimeProvider _clock = new(new DateTimeOffset(2026, 12, 25, 12, 0, 0, TimeSpan.Zero));
    private readonly AiWriteService _service;

    public AiWriteServiceTests()
    {
        _trades.Trades[TradeId] = new TradeDto
        {
            Id = TradeId, AccountId = "a1", Symbol = "MNQ", Side = "Long", EntryPrice = 21000m, ExitPrice = 21010m,
            Quantity = 1, Pnl = 18.5m, PnlSource = "provided", TradedOn = new DateOnly(2026, 12, 22), Tags = ["ORB"], Charges = 1.5m,
        };
        _service = new AiWriteService(_journals, _summaries, _trades,
            Options.Create(new JwtOptions { Key = "test-signing-key-for-ai-write-confirmation-0123456789" }), _clock);
    }

    /// <summary>
    /// 還沒有筆記：直接寫入，純文字轉成跳脫過的段落。
    /// </summary>
    [Fact]
    public async Task Journal_Empty_WritesDirectly()
    {
        var result = await _service.SaveTradeJournalAsync(Journal("第一段 <script>\n\n第二段", emotions: ["Calm"], mistakes: ["追高進場"]));

        result.Status.Should().Be(AiWriteStatus.Written);
        var saved = _journals.Saved[TradeId];
        saved.Notes.Should().Be("<p>第一段 &lt;script&gt;</p><p>第二段</p>");
        saved.Emotions.Should().Equal("Calm");
        saved.Mistakes.Should().ContainSingle(item => item.Label == "追高進場" && item.Checked);
    }

    /// <summary>
    /// 只有標準清單、沒勾任何錯誤的筆記也算空白，可以直接寫。
    /// </summary>
    [Fact]
    public async Task Journal_WithOnlyUncheckedStandardMistakes_CountsAsEmpty()
    {
        _journals.Seed(TradeId, "", [], [new Mistake { Label = "移動停損" }, new Mistake { Label = "追高進場" }]);

        var result = await _service.SaveTradeJournalAsync(Journal("檢討", mistakes: ["追高進場"]));

        result.Status.Should().Be(AiWriteStatus.Written);
        _journals.Saved[TradeId].Mistakes.Select(item => (item.Label, item.Checked))
            .Should().Equal(("移動停損", false), ("追高進場", true));
    }

    /// <summary>
    /// 已有筆記：第一次只回差異與確認碼、不寫入；帶確認碼才寫入，接在後面並保留截圖。
    /// </summary>
    [Fact]
    public async Task Journal_Existing_RequiresConfirmation_ThenAppends()
    {
        _journals.Seed(TradeId, "<p>原本的檢討</p>" + Screenshot, ["Calm"], []);

        var preview = await _service.SaveTradeJournalAsync(Journal("補充：出場太早"));

        preview.Status.Should().Be(AiWriteStatus.NeedsConfirmation);
        preview.ConfirmToken.Should().NotBeNullOrEmpty();
        _journals.SaveCount.Should().Be(0, "沒有確認碼不得寫入");
        var notes = preview.Changes.Single(change => change.Field == "notes");
        notes.Before.Should().Be("原本的檢討\n[截圖]");
        notes.After.Should().Be("原本的檢討\n[截圖]\n補充：出場太早");
        preview.Warnings.Should().BeEmpty();

        var written = await _service.SaveTradeJournalAsync(Journal("補充：出場太早", token: preview.ConfirmToken));

        written.Status.Should().Be(AiWriteStatus.Written);
        _journals.Saved[TradeId].Notes.Should().Be("<p>原本的檢討</p>" + Screenshot + "<p>補充：出場太早</p>");
        _journals.Saved[TradeId].Emotions.Should().Equal(["Calm"], "沒給情緒就不變");
    }

    /// <summary>
    /// 取代會刪掉截圖時要提醒。
    /// </summary>
    [Fact]
    public async Task Journal_ReplaceThatDropsScreenshots_Warns()
    {
        _journals.Seed(TradeId, "<p>舊</p>" + Screenshot + Screenshot, [], []);

        var preview = await _service.SaveTradeJournalAsync(Journal("全部重寫", replace: true));

        preview.Status.Should().Be(AiWriteStatus.NeedsConfirmation);
        preview.Warnings.Should().ContainSingle().Which.Should().Contain("2 張截圖");
    }

    /// <summary>
    /// 確認碼綁定預覽時的內容：預覽後內容被改過、提議內容不同、換到別筆交易、過期、竄改，都不寫入。
    /// </summary>
    [Fact]
    public async Task ConfirmToken_IsBoundToContentTargetAndTime()
    {
        _journals.Seed(TradeId, "<p>原本</p>", [], []);
        var token = (await _service.SaveTradeJournalAsync(Journal("補充"))).ConfirmToken;

        (await _service.SaveTradeJournalAsync(Journal("不同的補充", token: token))).Status
            .Should().Be(AiWriteStatus.ConfirmationInvalid, "提議內容不同");
        (await _service.SaveTradeJournalAsync(Journal("補充", token: token + "x"))).Status
            .Should().Be(AiWriteStatus.ConfirmationInvalid, "竄改");

        _trades.Trades[TradeId + 1] = _trades.Trades[TradeId];
        _journals.Seed(TradeId + 1, "<p>原本</p>", [], []);
        (await _service.SaveTradeJournalAsync(Journal("補充", token: token, tradeId: TradeId + 1))).Status
            .Should().Be(AiWriteStatus.ConfirmationInvalid, "別筆交易");

        _journals.Seed(TradeId, "<p>使用者剛剛在網頁改過</p>", [], []);
        (await _service.SaveTradeJournalAsync(Journal("補充", token: token))).Status
            .Should().Be(AiWriteStatus.ConfirmationInvalid, "預覽後內容被改過");

        _journals.SaveCount.Should().Be(0);

        var fresh = (await _service.SaveTradeJournalAsync(Journal("補充"))).ConfirmToken;
        _clock.Now = _clock.Now.AddMinutes(31);
        (await _service.SaveTradeJournalAsync(Journal("補充", token: fresh))).Status
            .Should().Be(AiWriteStatus.ConfirmationInvalid, "超過 30 分鐘");
    }

    /// <summary>
    /// 內容相同時不寫入；交易不存在時回 NotFound。
    /// </summary>
    [Fact]
    public async Task Journal_UnchangedOrMissingTrade()
    {
        _journals.Seed(TradeId, "<p>原本</p>", ["Calm"], []);

        (await _service.SaveTradeJournalAsync(Journal(null, emotions: ["Calm"]))).Status.Should().Be(AiWriteStatus.Unchanged);
        (await _service.SaveTradeJournalAsync(Journal("x", tradeId: 999))).Status.Should().Be(AiWriteStatus.NotFound);
    }

    /// <summary>
    /// 每日總結：空白直接寫；已有內容要確認；情緒空字串表示清除。
    /// </summary>
    [Fact]
    public async Task DailySummary_NewThenExisting()
    {
        var date = new DateOnly(2026, 12, 22);

        var created = await _service.SaveDailySummaryAsync(new AiDailySummaryChangeInfo { UserId = UserId, Date = date, NotesText = "今天守住紀律", Mood = "Calm" });
        created.Status.Should().Be(AiWriteStatus.Written);
        _summaries.Saved[date].Notes.Should().Be("<p>今天守住紀律</p>");

        var preview = await _service.SaveDailySummaryAsync(new AiDailySummaryChangeInfo { UserId = UserId, Date = date, Mood = "" });
        preview.Status.Should().Be(AiWriteStatus.NeedsConfirmation);
        preview.Changes.Should().ContainSingle(change => change.Field == "mood" && change.Before == "Calm" && change.After == null);

        var cleared = await _service.SaveDailySummaryAsync(new AiDailySummaryChangeInfo
        {
            UserId = UserId, Date = date, Mood = "", ConfirmToken = preview.ConfirmToken,
        });
        cleared.Status.Should().Be(AiWriteStatus.Written);
        _summaries.Saved[date].Mood.Should().BeNull();
        _summaries.Saved[date].Notes.Should().Be("<p>今天守住紀律</p>");
    }

    /// <summary>
    /// 修改交易一律先預覽（列出欄位前後），帶確認碼才寫入。
    /// </summary>
    [Fact]
    public async Task UpdateTrade_AlwaysPreviewsThenWrites()
    {
        var proposed = TradeChange(qty: 2, pnl: 37m);

        var preview = await _service.UpdateTradeAsync(new AiTradeUpdateInfo { TradeId = TradeId, Trade = proposed });

        preview.Status.Should().Be(AiWriteStatus.NeedsConfirmation);
        preview.Changes.Select(change => (change.Field, change.Before, change.After))
            .Should().BeEquivalentTo(new[] { ("qty", "1", "2"), ("pnl", "18.5", "37") });
        _trades.UpdateCount.Should().Be(0);

        var written = await _service.UpdateTradeAsync(new AiTradeUpdateInfo { TradeId = TradeId, Trade = TradeChange(qty: 2, pnl: 37m), ConfirmToken = preview.ConfirmToken });

        written.Status.Should().Be(AiWriteStatus.Written);
        written.Trade!.Quantity.Should().Be(2);
        _trades.UpdateCount.Should().Be(1);
    }

    /// <summary>
    /// 改了價格但沒給損益也沒要求重算：損益保留原值，並提醒。
    /// </summary>
    [Fact]
    public async Task UpdateTrade_PriceChangeWithoutPnl_Warns()
    {
        var preview = await _service.UpdateTradeAsync(new AiTradeUpdateInfo { TradeId = TradeId, Trade = TradeChange(exit: 21020m, pnl: 18.5m) });

        preview.Warnings.Should().ContainSingle().Which.Should().Contain("recalculatePnl");
        preview.Changes.Should().NotContain(change => change.Field == "pnl");
    }

    /// <summary>
    /// 確認碼不能跨工具使用：筆記的確認碼拿去改交易無效。
    /// </summary>
    [Fact]
    public async Task ConfirmToken_CannotCrossTools()
    {
        _journals.Seed(TradeId, "<p>原本</p>", [], []);
        var journalToken = (await _service.SaveTradeJournalAsync(Journal("補充"))).ConfirmToken;

        var result = await _service.UpdateTradeAsync(new AiTradeUpdateInfo { TradeId = TradeId, Trade = TradeChange(qty: 3), ConfirmToken = journalToken });

        result.Status.Should().Be(AiWriteStatus.ConfirmationInvalid);
        _trades.UpdateCount.Should().Be(0);
    }

    /// <summary>
    /// 可讀文字與純文字轉 HTML：保留段落與換行、截圖佔位、解碼 entity、跳脫輸入。
    /// </summary>
    [Fact]
    public void HtmlText_ReadableAndFromPlainText()
    {
        HtmlText.ToReadableText("<p>A &amp; B<br>第二行</p><ul><li>一</li><li>二</li></ul>" + Screenshot + "<p></p><p>結尾</p>")
            .Should().Be("A & B\n第二行\n\n- 一\n- 二\n[截圖]\n\n結尾");
        HtmlText.ToReadableText(null).Should().BeEmpty();
        HtmlText.FromPlainText("a < b\r\n同段\n\n\n第二段").Should().Be("<p>a &lt; b<br>同段</p><p>第二段</p>");
        HtmlText.FromPlainText("   ").Should().BeEmpty();
    }

    private static AiTradeJournalChangeInfo Journal(
        string? notes, bool replace = false, string[]? emotions = null, string[]? mistakes = null, string? token = null, long tradeId = TradeId) => new()
    {
        UserId = UserId,
        TradeId = tradeId,
        NotesText = notes,
        ReplaceNotes = replace,
        Emotions = emotions,
        MistakesMade = mistakes,
        ConfirmToken = token,
    };

    private SaveTradeInfo TradeChange(int? qty = null, decimal? exit = null, decimal? pnl = null)
    {
        var trade = _trades.Trades[TradeId];
        return new SaveTradeInfo
        {
            UserId = UserId,
            Sym = trade.Symbol,
            Side = trade.Side,
            Entry = trade.EntryPrice,
            Exit = exit ?? trade.ExitPrice,
            Qty = qty ?? trade.Quantity,
            TradedOn = trade.TradedOn,
            Tags = trade.Tags,
            Notes = trade.Notes,
            Pnl = pnl ?? trade.Pnl,
            Charges = trade.Charges,
        };
    }

    private class FakeJournalService : ITradeJournalService
    {
        private readonly Dictionary<long, TradeJournalDto> _store = new();

        public Dictionary<long, SaveTradeJournalInfo> Saved { get; } = new();

        public int SaveCount { get; private set; }

        public void Seed(long tradeId, string notes, IReadOnlyList<string> emotions, IReadOnlyList<Mistake> mistakes)
            => _store[tradeId] = new TradeJournalDto { TradeId = tradeId, Notes = notes, Emotions = emotions, Mistakes = mistakes };

        public Task<TradeJournalDto?> GetAsync(long userId, long tradeId, CancellationToken cancellationToken = default)
            => Task.FromResult(_store.TryGetValue(tradeId, out var journal) ? journal : null);

        public Task<bool> SaveAsync(SaveTradeJournalInfo info, CancellationToken cancellationToken = default)
        {
            SaveCount++;
            Saved[info.TradeId] = info;
            Seed(info.TradeId, info.Notes, info.Emotions, info.Mistakes);
            return Task.FromResult(true);
        }

        public Task<IReadOnlyList<TradeJournalSummaryDto>> GetAllAsync(long userId, bool includeArchived = false, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();

        public Task<IReadOnlyDictionary<string, string>> GetSearchTextAsync(TradeQueryInfo info, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();
    }

    private class FakeDailySummaryService : IDailySummaryService
    {
        public Dictionary<DateOnly, SaveDailySummaryInfo> Saved { get; } = new();

        public Task<DailySummaryDto?> GetAsync(long userId, DateOnly date, CancellationToken cancellationToken = default)
            => Task.FromResult(Saved.TryGetValue(date, out var saved)
                ? new DailySummaryDto { EntryDate = date, Mood = saved.Mood, Notes = saved.Notes }
                : null);

        public Task SaveAsync(SaveDailySummaryInfo info, CancellationToken cancellationToken = default)
        {
            Saved[info.EntryDate] = info;
            return Task.CompletedTask;
        }

        public Task<IReadOnlyList<DailySummaryDto>> GetForExportAsync(long userId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();

        public Task<IReadOnlyList<DailySummaryListItemDto>> GetAllAsync(long userId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();

        public Task<IReadOnlyDictionary<string, string>> GetSearchTextAsync(long userId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();
    }

    private class FakeTradeService : ITradeService
    {
        public Dictionary<long, TradeDto> Trades { get; } = new();

        public int UpdateCount { get; private set; }

        public Task<TradeDto?> GetTradeAsync(long id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(Trades.TryGetValue(id, out var trade) ? trade : null);

        public Task<UpdateTradeResult> UpdateTradeAsync(long id, SaveTradeInfo info, CancellationToken cancellationToken = default)
        {
            UpdateCount++;
            var trade = Trades[id];
            var updated = new TradeDto
            {
                Id = id, AccountId = trade.AccountId, Symbol = info.Sym, Side = info.Side, EntryPrice = info.Entry, ExitPrice = info.Exit,
                Quantity = info.Qty, Pnl = info.Pnl ?? trade.Pnl, TradedOn = info.TradedOn, Tags = info.Tags ?? trade.Tags, Charges = info.Charges,
            };
            Trades[id] = updated;
            return Task.FromResult(new UpdateTradeResult { Outcome = UpdateTradeOutcome.Success, Trade = updated });
        }

        public Task<IReadOnlyList<TradeDto>> GetTradesAsync(TradeQueryInfo info, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();

        public Task<TradeDto?> CreateTradeAsync(SaveTradeInfo info, CancellationToken cancellationToken = default, Guid? requestId = null)
            => throw new NotSupportedException();

        public Task<ImportTradesResult?> ImportTradesAsync(long userId, string accountId, IReadOnlyList<SaveTradeInfo> infos, CancellationToken cancellationToken = default, Guid? requestId = null)
            => throw new NotSupportedException();

        public Task<AverageLossDto> GetAverageLossAsync(long userId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();

        public Task<DeleteTradeResult> DeleteTradeAsync(long id, long userId, CancellationToken cancellationToken = default)
            => throw new NotSupportedException();
    }
}
