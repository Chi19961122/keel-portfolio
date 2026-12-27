using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Validators;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Repositories.Journal;
using Chi.TradeLog.Services.Journal;
using Chi.TradeLog.Services.Sanitization;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Journal;

/// <summary>
/// 逐筆交易筆記 Service 與 Validator 的單元測試（不需資料庫）。
/// 歸屬／IDOR 的正確性在 SQL，見 <c>TradeJournalEndpointTests</c>（真實資料庫）。
/// </summary>
public class TradeJournalServiceTests
{
    /// <summary>
    /// 消毒器必須真的接在新寫入路徑上——單獨測消毒器會通過，但若忘了在 Service 呼叫它，
    /// 惡意內容照樣落庫。這裡斷言「送進 Repository 的東西」已經消毒過（計畫 F6）。
    /// </summary>
    [Fact]
    public async Task SaveAsync_SanitizesNotes_BeforeReachingRepository()
    {
        var repository = new FakeTradeJournalRepository();
        var service = new TradeJournalService(repository, new NotesSanitizer());

        await service.SaveAsync(new SaveTradeJournalInfo
        {
            UserId = 1,
            TradeId = 42,
            Notes = "<img src=\"data:image/jpeg;base64,AAAA\">"
                    + "<script>alert(1)</script>"
                    + "<img src=\"data:image/svg+xml;base64,PHN2Zz4=\">",
            Emotions = [],
            Mistakes = [],
        });

        // 截圖留下、腳本消失、SVG data URI 被拔掉 src。
        repository.Upserted!.Notes.Should().Be("<img src=\"data:image/jpeg;base64,AAAA\"><img>");
    }

    /// <summary>
    /// 寫入帶入使用者與交易範圍，mistakes 序列化為 JSON。
    /// </summary>
    [Fact]
    public async Task SaveAsync_PassesUserAndTradeScope_AndSerializesMistakes()
    {
        var repository = new FakeTradeJournalRepository();
        var service = new TradeJournalService(repository, new NotesSanitizer());

        var saved = await service.SaveAsync(new SaveTradeJournalInfo
        {
            UserId = 7,
            TradeId = 99,
            Notes = "<p>n</p>",
            Emotions = ["Calm"],
            Mistakes = [new Mistake { Label = "Oversized position", Checked = true }],
        });

        saved.Should().BeTrue();
        repository.Upserted!.UserId.Should().Be(7);
        repository.Upserted.TradeId.Should().Be(99);
        repository.Upserted.Emotions.Should().Equal("Calm");
        repository.Upserted.Mistakes.Should().Contain("Oversized position").And.Contain("checked");
    }

    /// <summary>
    /// Repository 影響 0 列（交易不存在或不屬於該使用者）→ Service 回 <c>false</c>（Controller 回 404）。
    /// </summary>
    [Fact]
    public async Task SaveAsync_ReturnsFalse_WhenNoRowAffected()
    {
        var repository = new FakeTradeJournalRepository { AffectedRows = 0 };
        var service = new TradeJournalService(repository, new NotesSanitizer());

        var saved = await service.SaveAsync(new SaveTradeJournalInfo { UserId = 1, TradeId = 1 });

        saved.Should().BeFalse();
    }

    /// <summary>
    /// 查詢以使用者＋交易為條件；查無回 <c>null</c>；有則反序列化 mistakes。
    /// </summary>
    [Fact]
    public async Task GetAsync_QueriesByUserAndTrade_AndDeserializesMistakes()
    {
        var repository = new FakeTradeJournalRepository
        {
            Stored = new TradeJournalDataModel
            {
                TradeId = 5,
                UserId = 3,
                Notes = "<b>x</b>",
                Emotions = ["FOMO"],
                Mistakes = """[{"label":"Chased entry","checked":true}]""",
            },
        };
        var service = new TradeJournalService(repository, new NotesSanitizer());

        var result = await service.GetAsync(3, 5);

        repository.LastCondition!.UserId.Should().Be(3);
        repository.LastCondition.TradeId.Should().Be(5);
        result!.Mistakes.Should().ContainSingle().Which.Checked.Should().BeTrue();

        repository.Stored = null;
        (await service.GetAsync(3, 6)).Should().BeNull();
    }

    /// <summary>
    /// 清單預設不帶整包 notes，但帶摘要；帳戶／商品／日期來自交易。
    /// </summary>
    [Fact]
    public async Task GetAllAsync_OmitsNotesByDefault_ButKeepsSnippetAndTradeKey()
    {
        var repository = new FakeTradeJournalRepository
        {
            AllStored =
            [
                new TradeJournalListItemDataModel
                {
                    TradeId = 11,
                    AccountId = "a1",
                    Symbol = "MNQ",
                    TradedOn = new DateOnly(2026, 7, 5),
                    Notes = "<p>Chased the <b>open</b> early.</p>",
                    Emotions = ["FOMO"],
                    Mistakes = "[]",
                },
            ],
        };
        var service = new TradeJournalService(repository, new NotesSanitizer());

        var result = await service.GetAllAsync(1);

        result.Should().ContainSingle();
        result[0].TradeId.Should().Be(11);
        result[0].AccountId.Should().Be("a1");
        result[0].Date.Should().Be(new DateOnly(2026, 7, 5));
        result[0].Notes.Should().BeEmpty();
        result[0].NoteSnippet.Should().Be("Chased the open early.");
    }

    /// <summary>
    /// notes 長度上限沿用 <see cref="JournalLimits.NotesMaxLength"/>：上限 + 1 → 驗證失敗（Controller 回 400）。
    /// </summary>
    [Fact]
    public async Task Validator_RejectsNotes_OverLimit()
    {
        var validator = new SaveTradeJournalParameterValidator();

        var result = await validator.ValidateAsync(
            new SaveTradeJournalParameter { Notes = new string('x', JournalLimits.NotesMaxLength + 1) });

        result.IsValid.Should().BeFalse();
        result.Errors.Should().Contain(e => e.PropertyName == nameof(SaveTradeJournalParameter.Notes));
    }

    /// <summary>
    /// 剛好等於上限仍可通過——訂得比既有內容短會讓使用者存不回舊筆記。
    /// </summary>
    [Fact]
    public async Task Validator_AcceptsNotes_ExactlyAtLimit()
    {
        var validator = new SaveTradeJournalParameterValidator();

        var result = await validator.ValidateAsync(
            new SaveTradeJournalParameter { Notes = new string('x', JournalLimits.NotesMaxLength) });

        result.IsValid.Should().BeTrue();
    }

    private class FakeTradeJournalRepository : ITradeJournalRepository
    {
        public TradeJournalDataModel? Stored { get; set; }

        public TradeJournalDataModel? Upserted { get; private set; }

        public TradeJournalCondition? LastCondition { get; private set; }

        public int AffectedRows { get; set; } = 1;

        public IReadOnlyList<TradeJournalListItemDataModel> AllStored { get; set; } = [];

        public Task<TradeJournalDataModel?> GetAsync(
            TradeJournalCondition condition, CancellationToken cancellationToken = default)
        {
            LastCondition = condition;
            return Task.FromResult(Stored);
        }

        public Task<int> UpsertAsync(TradeJournalDataModel journal, CancellationToken cancellationToken = default)
        {
            Upserted = journal;
            return Task.FromResult(AffectedRows);
        }

        public Task<IReadOnlyList<TradeJournalListItemDataModel>> GetAllByUserAsync(
            long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(AllStored);
    }
}
