using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Validators;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Journal;

/// <summary>
/// notes 長度上限的驗證測試（交易筆記與每日總結兩條路徑共用同一組限制）。
/// </summary>
public class JournalNotesLimitTests
{
    private readonly SaveTradeJournalParameterValidator _journalValidator = new();
    private readonly SaveDailySummaryParameterValidator _dailyValidator = new();

    /// <summary>
    /// 沒有上限時，單一請求就能寫入數百 MB 到 PostgreSQL 的 <c>text</c> 欄位；
    /// 驗證器應在持久化前拒絕超長筆記。
    /// </summary>
    [Fact]
    public async Task Journal_RejectsNotes_OverLimit()
    {
        var parameter = new SaveTradeJournalParameter
        {
            Notes = new string('x', JournalLimits.NotesMaxLength + 1),
        };

        var result = await _journalValidator.ValidateAsync(parameter);

        result.IsValid.Should().BeFalse();
        result.Errors.Should().Contain(e => e.PropertyName == nameof(SaveTradeJournalParameter.Notes));
    }

    /// <summary>
    /// 邊界必須是「剛好等於上限仍可通過」——訂得比既有內容短會讓使用者存不回舊日記，
    /// 那是直接的資料遺失，比沒有上限更糟。
    /// </summary>
    [Fact]
    public async Task Journal_AcceptsNotes_ExactlyAtLimit()
    {
        var parameter = new SaveTradeJournalParameter
        {
            Notes = new string('x', JournalLimits.NotesMaxLength),
        };

        var result = await _journalValidator.ValidateAsync(parameter);

        result.IsValid.Should().BeTrue();
    }

    /// <summary>
    /// 正常使用（4 張截圖 ＋ 文字）必須遠低於上限，否則限制就是在傷害使用者而非擋攻擊。
    /// 以每張 500KB 的上界估算，4 張約 2MB。
    /// </summary>
    [Fact]
    public async Task Journal_AcceptsRealisticFourScreenshotPayload()
    {
        var fourScreenshots = new string('A', 4 * 500 * 1024);
        var parameter = new SaveTradeJournalParameter
        {
            Notes = fourScreenshots,
        };

        var result = await _journalValidator.ValidateAsync(parameter);

        result.IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task DailySummary_RejectsNotes_OverLimit()
    {
        var parameter = new SaveDailySummaryParameter
        {
            Notes = new string('x', JournalLimits.NotesMaxLength + 1),
        };

        var result = await _dailyValidator.ValidateAsync(parameter);

        result.IsValid.Should().BeFalse();
    }

    /// <summary>
    /// notes 為 <c>null</c>（清除筆記）不得被長度規則誤擋。
    /// </summary>
    [Fact]
    public async Task DailySummary_AcceptsNullNotes()
    {
        var result = await _dailyValidator.ValidateAsync(new SaveDailySummaryParameter { Notes = null });

        result.IsValid.Should().BeTrue();
    }
}
