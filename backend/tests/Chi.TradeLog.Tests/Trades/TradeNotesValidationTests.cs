using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Validators;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Trades;

/// <summary>
/// 交易備註（<c>trades.notes</c>）的長度驗證。三條寫入路徑（新增／更新／匯入）共用同一組限制。
/// </summary>
public class TradeNotesValidationTests
{
    private readonly CreateTradeParameterValidator _createValidator = new();
    private readonly UpdateTradeParameterValidator _updateValidator = new();
    private readonly ImportTradeRowValidator _importRowValidator = new();

    private static CreateTradeParameter CreateParameter(string? notes) => new()
    {
        AccountId = "a1",
        Sym = "MNQ",
        Side = "Long",
        Entry = 100m,
        Exit = 110m,
        Qty = 1,
        Date = new DateOnly(2026, 7, 15),
        Notes = notes,
    };

    private static UpdateTradeParameter UpdateParameter(string? notes) => new()
    {
        Sym = "MNQ",
        Side = "Long",
        Entry = 100m,
        Exit = 110m,
        Qty = 1,
        Date = new DateOnly(2026, 7, 15),
        Notes = notes,
    };

    private static ImportTradeRow ImportRow(string? notes) => new()
    {
        Sym = "MNQ",
        Side = "Long",
        Entry = 100m,
        Exit = 110m,
        Qty = 1,
        Date = new DateOnly(2026, 7, 15),
        Notes = notes,
    };

    [Fact]
    public async Task Create_RejectsNotes_OverLimit()
    {
        var result = await _createValidator.ValidateAsync(
            CreateParameter(new string('x', TradeLimits.NotesMaxLength + 1)));

        result.IsValid.Should().BeFalse();
        result.Errors.Should().Contain(e => e.PropertyName == nameof(CreateTradeParameter.Notes));
    }

    /// <summary>
    /// 邊界：剛好等於上限必須通過——差一個字就被擋會讓使用者莫名其妙存不了。
    /// </summary>
    [Fact]
    public async Task Create_AcceptsNotes_ExactlyAtLimit()
    {
        var result = await _createValidator.ValidateAsync(
            CreateParameter(new string('x', TradeLimits.NotesMaxLength)));

        result.IsValid.Should().BeTrue();
    }

    /// <summary>
    /// 備註是選填：<c>null</c> 與空白都必須通過驗證（Service 會正規化成 <c>null</c>）。
    /// 若在這裡擋掉空白，使用者就沒辦法「清空備註」。
    /// </summary>
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task Create_AcceptsBlankNotes(string? notes)
    {
        var result = await _createValidator.ValidateAsync(CreateParameter(notes));

        result.IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task Update_RejectsNotes_OverLimit()
    {
        var result = await _updateValidator.ValidateAsync(
            UpdateParameter(new string('x', TradeLimits.NotesMaxLength + 1)));

        result.IsValid.Should().BeFalse();
    }

    /// <summary>
    /// 匯入列同樣要擋——否則超長備註可經由匯入路徑繞過新增路徑的限制。
    /// </summary>
    [Fact]
    public async Task ImportRow_RejectsNotes_OverLimit()
    {
        var result = await _importRowValidator.ValidateAsync(
            ImportRow(new string('x', TradeLimits.NotesMaxLength + 1)));

        result.IsValid.Should().BeFalse();
    }

    [Fact]
    public async Task ImportRow_AcceptsRealisticNote()
    {
        var result = await _importRowValidator.ValidateAsync(ImportRow("破前高才進，結果是假突破"));

        result.IsValid.Should().BeTrue();
    }
}
