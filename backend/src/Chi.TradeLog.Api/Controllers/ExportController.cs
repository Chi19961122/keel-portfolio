using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Services.AccountTransactions;
using Chi.TradeLog.Services.DailySummary;
using Chi.TradeLog.Services.Journal;
using Chi.TradeLog.Services.Settings;
using Chi.TradeLog.Services.Trades;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// 全資料匯出 API。回傳本人全部資料（多租戶隔離：一律以 JWT 使用者為範圍）。
/// </summary>
[Route("api/[controller]")]
[Authorize]
public class ExportController : ApiControllerBase
{
    private readonly ISettingsService _settingsService;
    private readonly ITradeService _tradeService;
    private readonly ITradeJournalService _tradeJournalService;
    private readonly IDailySummaryService _dailySummaryService;
    private readonly IAccountTransactionService _transactionService;

    /// <summary>
    /// 建立匯出 Controller。
    /// </summary>
    public ExportController(
        ISettingsService settingsService,
        ITradeService tradeService,
        ITradeJournalService tradeJournalService,
        IDailySummaryService dailySummaryService,
        IAccountTransactionService transactionService)
    {
        _settingsService = settingsService;
        _tradeService = tradeService;
        _tradeJournalService = tradeJournalService;
        _dailySummaryService = dailySummaryService;
        _transactionService = transactionService;
    }

    /// <summary>
    /// 匯出本人設定、交易、完整交易筆記、每日總結、資金帳目與紀律規則。
    /// </summary>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>完整匯出內容。</returns>
    /// <remarks>
    /// <c>journals[]</c> 自逐筆交易筆記（Migration 0029，計畫 S2）起只讀 <c>trade_journals</c> join <c>trades</c>
    /// （兩邊都帶 <c>user_id</c>），每筆帶 <c>tradeId</c> 對回 <c>trades[].id</c>，帳戶／商品／日期由交易導出。
    /// **不 union** 凍結的 <c>journal_entries</c> 與 <c>journal_entries_legacy</c>——否則已刪交易的筆記會在匯出重現。
    /// 這是匯出檔形狀的破壞性變更（舊消費端以 accountId+symbol+date 對應者須改用 tradeId）。
    /// </remarks>
    /// <response code="200">匯出成功。</response>
    [HttpGet]
    [ProducesResponseType(typeof(ExportViewModel), StatusCodes.Status200OK)]
    public async Task<ActionResult<ExportViewModel>> ExportAsync(CancellationToken cancellationToken)
    {
        var settings = await _settingsService.GetSettingsAsync(CurrentUserId, cancellationToken);
        var accountIds = settings.Platforms
            .SelectMany(platform => platform.Accounts)
            .Select(account => account.Id)
            .ToList();
        var trades = await _tradeService.GetTradesAsync(
            new TradeQueryInfo { UserId = CurrentUserId, AccountIds = accountIds }, cancellationToken);
        var journals = await _tradeJournalService.GetAllAsync(
            CurrentUserId, includeNotes: true, cancellationToken);
        var dailySummaries = await _dailySummaryService.GetForExportAsync(CurrentUserId, cancellationToken);
        var transactions = await _transactionService.GetTransactionsAsync(
            new AccountTransactionQueryInfo { UserId = CurrentUserId }, cancellationToken);
        var disciplineRules = await _settingsService.GetDisciplineRulesAsync(CurrentUserId, cancellationToken);

        return Ok(new ExportViewModel
        {
            ExportedAt = DateTimeOffset.UtcNow,
            Settings = ApiMapper.ToViewModel(settings),
            Trades = trades.Select(ApiMapper.ToViewModel).ToArray(),
            Journals = journals.Select(ApiMapper.ToExportViewModel).ToArray(),
            DailySummaries = dailySummaries.Select(ApiMapper.ToViewModel).ToArray(),
            Transactions = transactions.Select(ApiMapper.ToViewModel).ToArray(),
            DisciplineRules = disciplineRules,
        });
    }
}
