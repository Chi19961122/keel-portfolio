using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Services.DailySummary;
using Chi.TradeLog.Services.Journal;
using FluentValidation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// 交易筆記（逐筆，<c>/trades*</c>）與每日總結（<c>/daily*</c>）的查詢與儲存 API。
/// <para>
/// 舊的「商品×日」端點（<c>GET /api/journal</c>、<c>GET /api/journal/all</c>、<c>PUT /api/journal</c>）
/// 已於逐筆交易筆記計畫 S3 移除；其資料表 <c>journal_entries</c> 凍結保留為備份，本 Controller 不再讀寫。
/// </para>
/// </summary>
[Route("api/[controller]")]
[Authorize]
public class JournalController : ApiControllerBase
{
    private readonly ITradeJournalService _tradeJournalService;
    private readonly IDailySummaryService _dailySummaryService;
    private readonly IValidator<SaveTradeJournalParameter> _saveTradeJournalValidator;
    private readonly IValidator<SaveDailySummaryParameter> _saveDailyValidator;
    private readonly IValidator<TradeQueryParameter> _tradeQueryValidator;

    /// <summary>
    /// 建立交易日記 Controller。
    /// </summary>
    public JournalController(
        ITradeJournalService tradeJournalService,
        IDailySummaryService dailySummaryService,
        IValidator<SaveTradeJournalParameter> saveTradeJournalValidator,
        IValidator<SaveDailySummaryParameter> saveDailyValidator,
        IValidator<TradeQueryParameter> tradeQueryValidator)
    {
        _tradeJournalService = tradeJournalService;
        _dailySummaryService = dailySummaryService;
        _saveTradeJournalValidator = saveTradeJournalValidator;
        _saveDailyValidator = saveDailyValidator;
        _tradeQueryValidator = tradeQueryValidator;
    }

    /// <summary>
    /// 取得指定交易的筆記（逐筆交易筆記）。
    /// <para>
    /// 交易不存在、不屬於目前使用者、或尚無筆記，一律回**逐字相同**的 404：<c>tradeId</c> 是循序可枚舉的，
    /// 任何差異（含 403）都會讓這個端點變成探測他人交易是否存在的 oracle。
    /// </para>
    /// </summary>
    /// <param name="tradeId">交易 id。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>交易筆記內容。</returns>
    /// <response code="200">查詢成功。</response>
    /// <response code="404">尚無筆記，或交易不存在／不屬於目前使用者（不區分）。</response>
    [HttpGet("trades/{tradeId:long}")]
    [ProducesResponseType(typeof(TradeJournalViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<TradeJournalViewModel>> GetTradeJournalAsync(
        long tradeId,
        CancellationToken cancellationToken)
    {
        var dto = await _tradeJournalService.GetAsync(CurrentUserId, tradeId, cancellationToken);
        if (dto is null)
        {
            return NotFound();
        }
        return Ok(ApiMapper.ToViewModel(dto));
    }

    /// <summary>
    /// 儲存指定交易的筆記（新增或更新，整份覆寫）。交易 id 取自路由。
    /// </summary>
    /// <param name="tradeId">交易 id。</param>
    /// <param name="parameter">筆記內容（notes／情緒／錯誤檢討）。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">儲存成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="404">交易不存在或不屬於目前使用者（不區分）。</response>
    [HttpPut("trades/{tradeId:long}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> SaveTradeJournalAsync(
        long tradeId,
        [FromBody] SaveTradeJournalParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _saveTradeJournalValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var info = ApiMapper.ToInfo(parameter);
        info.UserId = CurrentUserId;
        info.TradeId = tradeId;
        var saved = await _tradeJournalService.SaveAsync(info, cancellationToken);
        return saved ? NoContent() : NotFound();
    }

    /// <summary>
    /// 取得自己的全部交易筆記摘要（不含 notes；帳戶／商品／日期由交易導出），供行為分析／feed 聚合。
    /// <para>取代已移除的舊 <c>GET /api/journal/all</c>（商品×日）。</para>
    /// </summary>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>交易筆記摘要清單。</returns>
    /// <response code="200">查詢成功。</response>
    [HttpGet("trades")]
    [ProducesResponseType(typeof(IReadOnlyList<TradeJournalSummaryViewModel>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<TradeJournalSummaryViewModel>>> GetAllTradeJournalsAsync(
        CancellationToken cancellationToken)
    {
        var dtos = await _tradeJournalService.GetAllAsync(CurrentUserId, cancellationToken: cancellationToken);
        return Ok(dtos.Select(ApiMapper.ToViewModel).ToArray());
    }

    /// <summary>
    /// 取得自己的全部每日總結清單（輕量：日期、情緒與筆記純文字摘要，不含整包 notes HTML）。
    /// </summary>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>每日總結清單。</returns>
    /// <response code="200">查詢成功。</response>
    [HttpGet("daily")]
    [ProducesResponseType(typeof(IReadOnlyList<DailySummaryListItemViewModel>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<DailySummaryListItemViewModel>>> GetDailySummariesAsync(
        CancellationToken cancellationToken)
    {
        var dtos = await _dailySummaryService.GetAllAsync(CurrentUserId, cancellationToken);
        return Ok(dtos.Select(ApiMapper.ToViewModel).ToArray());
    }

    /// <summary>
    /// 取得指定日期的每日總結完整內容（含 notes）。
    /// </summary>
    /// <param name="date">總結日期（ISO <c>yyyy-MM-dd</c>）。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>單日總結內容。</returns>
    /// <response code="200">查詢成功。</response>
    /// <response code="404">尚無此日期的總結。</response>
    [HttpGet("daily/{date}")]
    [ProducesResponseType(typeof(DailySummaryViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<DailySummaryViewModel>> GetDailySummaryAsync(
        DateOnly date,
        CancellationToken cancellationToken)
    {
        var dto = await _dailySummaryService.GetAsync(CurrentUserId, date, cancellationToken);
        if (dto is null)
        {
            return NotFound();
        }
        return Ok(ApiMapper.ToViewModel(dto));
    }

    /// <summary>
    /// 儲存指定日期的每日總結（新增或更新）。日期取自路由。
    /// </summary>
    /// <param name="date">總結日期（ISO <c>yyyy-MM-dd</c>）。</param>
    /// <param name="parameter">總結內容（情緒、筆記）。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">儲存成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    [HttpPut("daily/{date}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> SaveDailySummaryAsync(
        DateOnly date,
        [FromBody] SaveDailySummaryParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _saveDailyValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var info = ApiMapper.ToInfo(parameter);
        info.UserId = CurrentUserId;
        info.EntryDate = date;
        await _dailySummaryService.SaveAsync(info, cancellationToken);
        return NoContent();
    }

    /// <summary>
    /// 搜尋時按需取得已選帳戶的逐筆長文，不傳 HTML、圖片或關鍵字。
    /// </summary>
    [HttpGet("text/trades")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType(typeof(IReadOnlyDictionary<string, string>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<IReadOnlyDictionary<string, string>>> GetTradeTextAsync(
        [FromQuery] TradeQueryParameter parameter, CancellationToken cancellationToken)
    {
        var validation = await _tradeQueryValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var info = ApiMapper.ToInfo(parameter);
        info.UserId = CurrentUserId;
        return Ok(await _tradeJournalService.GetSearchTextAsync(info, cancellationToken));
    }

    /// <summary>
    /// 搜尋時按需取得每日總結長文，範圍為登入者本人。
    /// </summary>
    [HttpGet("text/daily")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType(typeof(IReadOnlyDictionary<string, string>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyDictionary<string, string>>> GetDailyTextAsync(
        CancellationToken cancellationToken)
        => Ok(await _dailySummaryService.GetSearchTextAsync(CurrentUserId, cancellationToken));
}
