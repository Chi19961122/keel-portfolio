using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Validators;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Trades;

/// <summary>
/// 匯入筆數上限的驗證測試。
/// </summary>
public class ImportTradesLimitTests
{
    private readonly ImportTradesParameterValidator _validator = new();

    /// <summary>
    /// 沒有上限時，單一請求即可於一個 transaction 內塞進數百萬列
    /// ，因此需在資料庫交易開始前檢查筆數。
    /// </summary>
    [Fact]
    public async Task RejectsImport_OverRowLimit()
    {
        var parameter = CreateParameter(ImportTradesParameterValidator.MaxImportRows + 1);

        var result = await _validator.ValidateAsync(parameter);

        result.IsValid.Should().BeFalse();
        result.Errors.Should().Contain(e => e.ErrorMessage.Contains("單次匯入上限"));
    }

    /// <summary>
    /// 邊界：剛好等於上限必須通過。
    /// 上限的設計意圖是「極活躍使用者的整年歷史仍可一次匯入」，
    /// 差一筆就失敗會讓使用者在不知情下被擋。
    /// </summary>
    [Fact]
    public async Task AcceptsImport_ExactlyAtRowLimit()
    {
        var parameter = CreateParameter(ImportTradesParameterValidator.MaxImportRows);

        var result = await _validator.ValidateAsync(parameter);

        result.IsValid.Should().BeTrue();
    }

    /// <summary>
    /// 真實量級（一年約 250 個交易日、每日 5 筆＝1,250 筆）必須順利通過，
    /// 否則限制是在傷害使用者而不是擋濫用。
    /// </summary>
    [Fact]
    public async Task AcceptsRealisticYearOfTrades()
    {
        var parameter = CreateParameter(1250);

        var result = await _validator.ValidateAsync(parameter);

        result.IsValid.Should().BeTrue();
    }

    [Fact]
    public async Task StillRejectsEmptyImport()
    {
        var parameter = CreateParameter(0);

        var result = await _validator.ValidateAsync(parameter);

        result.IsValid.Should().BeFalse();
    }

    private static ImportTradesParameter CreateParameter(int rowCount)
    {
        var rows = Enumerable.Range(0, rowCount).Select(i => new ImportTradeRow
        {
            Sym = "MNQ",
            Side = i % 2 == 0 ? "Long" : "Short",
            Entry = 100m,
            Exit = 110m,
            Qty = 1,
            Date = new DateOnly(2026, 7, 5),
        }).ToList();

        return new ImportTradesParameter { AccountId = "a1", Trades = rows };
    }
}
