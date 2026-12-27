using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Models.Dtos;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Trades;

/// <summary>
/// 交易請求和回應的欄位對應，包含可省略的帳戶和標籤，以及前端依賴的欄位名稱。
/// </summary>
public class UpdateTradeMappingTests
{
    [Fact]
    public void UpdateTradeParameter_AccountId_ReachesSaveTradeInfo()
    {
        var info = ApiMapper.ToInfo(new UpdateTradeParameter
        {
            AccountId = "acct-target",
            RecalculatePnl = true,
            ReplaceTimes = true,
            Tags = [],
            Sym = "MNQ",
            Side = "Long",
            Entry = 100m,
            Exit = 110m,
            Qty = 1,
            Date = new DateOnly(2026, 7, 20),
        });

        info.AccountId.Should().Be("acct-target");
        info.TradedOn.Should().Be(new DateOnly(2026, 7, 20));
        info.Tags.Should().NotBeNull().And.BeEmpty();
        info.RecalculatePnl.Should().BeTrue();
        info.ReplaceTimes.Should().BeTrue();
        info.UserId.Should().Be(0);
    }

    /// <summary>
    /// 不送 <c>accountId</c> 時，InfoModel 必須落在「空值」——Service 據此沿用原帳戶。
    /// 若映射把它變成別的東西（例如某個預設帳戶 id），舊客戶端的編輯會把交易搬走。
    /// </summary>
    [Fact]
    public void UpdateTradeParameter_WithoutAccountId_LeavesInfoAccountIdBlank()
    {
        var info = ApiMapper.ToInfo(new UpdateTradeParameter
        {
            Sym = "MNQ",
            Side = "Long",
            Entry = 100m,
            Exit = 110m,
            Qty = 1,
            Date = new DateOnly(2026, 7, 20),
        });

        string.IsNullOrWhiteSpace(info.AccountId).Should().BeTrue();
        info.Tags.Should().BeNull();
        info.RecalculatePnl.Should().BeFalse();
        info.ReplaceTimes.Should().BeFalse();
    }

    [Fact]
    public void ImportAndCreate_DefaultTagsToEmpty_ImportPreservesExplicitAmountsAndDestination()
    {
        var imported = ApiMapper.ToInfo(new ImportTradeRow
        {
            DestinationAccountId = "acct-b",
            PnlSource = "provided",
            Pnl = 12.50m,
            Charges = null,
        });

        imported.AccountId.Should().Be("acct-b");
        imported.PnlSource.Should().Be("provided");
        imported.Pnl.Should().Be(12.50m);
        imported.Charges.Should().BeNull();
        imported.Tags.Should().NotBeNull().And.BeEmpty();
        ApiMapper.ToInfo(new ImportTradeRow()).AccountId.Should().BeEmpty();
        ApiMapper.ToInfo(new CreateTradeParameter()).Tags.Should().NotBeNull().And.BeEmpty();
    }

    /// <summary>
    /// 更新交易的回應就是一般的 <see cref="TradeViewModel"/>（逐筆交易筆記計畫 S2 起移除了
    /// 更新專用、多帶 <c>journalMoved</c> 的 ViewModel）：前端「把回應當一筆 Trade 解析」照常成立。
    /// </summary>
    [Fact]
    public void TradeDto_MapsToTradeViewModel_ForUpdateResponse()
    {
        var viewModel = ApiMapper.ToViewModel(new TradeDto
        {
            Id = 7,
            AccountId = "acct-a",
            Symbol = "MNQ",
            Side = "Long",
            EntryPrice = 21500m,
            ExitPrice = 21550m,
            Quantity = 2,
            Pnl = 200m,
            TradedOn = new DateOnly(2026, 7, 20),
            Tags = ["manual"],
        });

        viewModel.Id.Should().Be("7");
        viewModel.AccountId.Should().Be("acct-a");
        viewModel.Sym.Should().Be("MNQ");
        viewModel.Entry.Should().Be(21500m);
        viewModel.Exit.Should().Be(21550m);
        viewModel.Qty.Should().Be(2);
        viewModel.Tags.Should().Equal("manual");
        viewModel.Date.Should().Be(new DateOnly(2026, 7, 20));
    }

    [Fact]
    public void TradeAndJournal_KeepMatchingStringIds_SummaryAndExportUseDifferentText()
    {
        var trade = ApiMapper.ToViewModel(new TradeDto { Id = long.MaxValue });
        var journal = new TradeJournalSummaryDto
        {
            TradeId = long.MaxValue,
            NoteSnippet = "摘要",
            Notes = "完整筆記",
            NoteTruncated = true,
            ScreenshotCount = 1,
        };
        var summary = ApiMapper.ToViewModel(journal);
        var export = ApiMapper.ToExportViewModel(journal);

        trade.Id.Should().Be("9223372036854775807");
        summary.TradeId.Should().Be(trade.Id);
        summary.NoteSnippet.Should().Be("摘要");
        summary.NoteTruncated.Should().BeTrue();
        summary.ScreenshotCount.Should().Be(1);
        export.TradeId.Should().Be(trade.Id);
        export.Notes.Should().Be("完整筆記");
    }
}
