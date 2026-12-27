using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Repositories.DailySummary;
using Chi.TradeLog.Services.DailySummary;
using Chi.TradeLog.Services.Sanitization;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Journal;

public class DailySummaryServiceTests
{
    [Fact]
    public async Task GetAsync_ReturnsNull_WhenNotFound()
    {
        var repository = new FakeDailySummaryRepository { Stored = null };
        var service = new DailySummaryService(repository, new NotesSanitizer());

        var result = await service.GetAsync(1, new DateOnly(2026, 7, 12));

        result.Should().BeNull();
    }

    [Fact]
    public async Task GetAsync_ReturnsFullContent_WhenFound()
    {
        var repository = new FakeDailySummaryRepository
        {
            Stored = new DailySummaryDataModel
            {
                UserId = 1,
                EntryDate = new DateOnly(2026, 7, 12),
                Mood = "Calm",
                Notes = "<p>Good discipline today.</p>",
            },
        };
        var service = new DailySummaryService(repository, new NotesSanitizer());

        var result = await service.GetAsync(1, new DateOnly(2026, 7, 12));

        result.Should().NotBeNull();
        result!.Mood.Should().Be("Calm");
        result.Notes.Should().Be("<p>Good discipline today.</p>");
        result.EntryDate.Should().Be(new DateOnly(2026, 7, 12));
    }

    [Fact]
    public async Task GetAllAsync_ReturnsSnippet_NotFullNotes()
    {
        var repository = new FakeDailySummaryRepository
        {
            AllStored =
            [
                new DailySummaryDataModel
                {
                    UserId = 1,
                    EntryDate = new DateOnly(2026, 7, 12),
                    Mood = "Confident",
                    Notes = "<p>Followed the <b>plan</b> and sized correctly.</p><img src=\"data:image/jpeg;base64,AAAA\" data-review=\"{}\">",
                },
                new DailySummaryDataModel
                {
                    UserId = 1,
                    EntryDate = new DateOnly(2026, 7, 11),
                    Mood = null,
                    Notes = null,
                },
            ],
        };
        var service = new DailySummaryService(repository, new NotesSanitizer());

        var result = await service.GetAllAsync(1);

        result.Should().HaveCount(2);
        result[0].Mood.Should().Be("Confident");
        result[0].NoteSnippet.Should().Be("Followed the plan and sized correctly.");
        result[0].ScreenshotCount.Should().Be(1);
        result[1].ScreenshotCount.Should().Be(0);
        result[1].Mood.Should().BeNull();
        result[1].NoteSnippet.Should().BeNull(); // 無筆記 → null
    }

    [Fact]
    public async Task SaveAsync_CarriesUserScope()
    {
        var repository = new FakeDailySummaryRepository();
        var service = new DailySummaryService(repository, new NotesSanitizer());
        var info = new SaveDailySummaryInfo
        {
            UserId = 7,
            EntryDate = new DateOnly(2026, 7, 12),
            Mood = "Disciplined",
            Notes = "<p>notes</p>",
        };

        await service.SaveAsync(info);

        repository.Upserted.Should().NotBeNull();
        repository.Upserted!.UserId.Should().Be(7); // 寫入帶入使用者範圍（多租戶隔離）
        repository.Upserted.EntryDate.Should().Be(new DateOnly(2026, 7, 12));
        repository.Upserted.Mood.Should().Be("Disciplined");
        repository.Upserted.Notes.Should().Be("<p>notes</p>");
    }

    /// <summary>
    /// 消毒器必須真的接在寫入路徑上（每日總結的 notes 與日記走各自的 Service，
    /// 只接一邊等於另一邊完全沒防護）。
    /// </summary>
    [Fact]
    public async Task SaveAsync_SanitizesNotes_BeforeReachingRepository()
    {
        var repository = new FakeDailySummaryRepository();
        var service = new DailySummaryService(repository, new NotesSanitizer());

        await service.SaveAsync(new SaveDailySummaryInfo
        {
            UserId = 7,
            EntryDate = new DateOnly(2026, 7, 12),
            Mood = null,
            Notes = "<img src=\"data:image/jpeg;base64,AAAA\"><script>alert(1)</script>",
        });

        repository.Upserted!.Notes.Should().Be("<img src=\"data:image/jpeg;base64,AAAA\">");
    }

    private class FakeDailySummaryRepository : IDailySummaryRepository
    {
        public DailySummaryDataModel? Stored { get; set; }
        public DailySummaryDataModel? Upserted { get; private set; }
        public IReadOnlyList<DailySummaryDataModel> AllStored { get; set; } = [];

        public Task<IReadOnlyList<DailySummaryDataModel>> GetAllByUserAsync(
            long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(AllStored);

        public Task<DailySummaryDataModel?> GetAsync(
            long userId, DateOnly date, CancellationToken cancellationToken = default)
            => Task.FromResult(Stored);

        public Task UpsertAsync(DailySummaryDataModel summary, CancellationToken cancellationToken = default)
        {
            Upserted = summary;
            return Task.CompletedTask;
        }
    }
}
