using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Services.Trades;
using FluentValidation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// 交易查詢與維護 API。
/// </summary>
[Route("api/[controller]")]
[Authorize]
public class TradesController : ApiControllerBase
{
    private readonly ITradeService _tradeService;
    private readonly IValidator<TradeQueryParameter> _queryValidator;
    private readonly IValidator<CreateTradeParameter> _createValidator;
    private readonly IValidator<UpdateTradeParameter> _updateValidator;
    private readonly IValidator<ImportTradesParameter> _importValidator;

    /// <summary>
    /// 建立交易 Controller。
    /// </summary>
    public TradesController(
        ITradeService tradeService,
        IValidator<TradeQueryParameter> queryValidator,
        IValidator<CreateTradeParameter> createValidator,
        IValidator<UpdateTradeParameter> updateValidator,
        IValidator<ImportTradesParameter> importValidator)
    {
        _tradeService = tradeService;
        _queryValidator = queryValidator;
        _createValidator = createValidator;
        _updateValidator = updateValidator;
        _importValidator = importValidator;
    }

    /// <summary>
    /// 依帳戶查詢交易，依交易日期由新到舊排序。
    /// </summary>
    /// <param name="parameter">查詢參數（帳戶 ID 清單）。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>符合條件的交易清單。</returns>
    /// <response code="200">查詢成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<TradeViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<ActionResult<IReadOnlyList<TradeViewModel>>> GetTradesAsync(
        [FromQuery] TradeQueryParameter parameter,
        CancellationToken cancellationToken)
        => QueryTradesAsync(parameter, null, cancellationToken);

    /// <summary>
    /// 依選取帳戶，查詢指定交易日尚未寫筆記的交易。日期由前端依使用者本地日曆傳入。
    /// </summary>
    /// <param name="date">交易日期（yyyy-MM-dd）。</param>
    /// <param name="parameter">查詢範圍，至少需要一個帳戶。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    [HttpGet("missing-journal/{date}")]
    [ProducesResponseType(typeof(IReadOnlyList<TradeViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public Task<ActionResult<IReadOnlyList<TradeViewModel>>> GetMissingJournalAsync(
        [FromRoute] DateOnly date,
        [FromQuery] TradeQueryParameter parameter,
        CancellationToken cancellationToken)
        => QueryTradesAsync(parameter, date, cancellationToken);

    /// <summary>
    /// 一般清單與待寫提醒共用帳戶驗證及登入者範圍，僅提醒傳入日期。
    /// </summary>
    private async Task<ActionResult<IReadOnlyList<TradeViewModel>>> QueryTradesAsync(
        TradeQueryParameter parameter, DateOnly? missingJournalOn, CancellationToken cancellationToken)
    {
        var validationResult = await _queryValidator.ValidateAsync(parameter, cancellationToken);
        if (validationResult.IsValid is false)
        {
            return ValidationProblemFrom(validationResult);
        }

        var info = ApiMapper.ToInfo(parameter);
        info.UserId = CurrentUserId;
        info.MissingJournalOn = missingJournalOn;
        var dtos = await _tradeService.GetTradesAsync(info, cancellationToken);
        var viewModels = dtos.Select(ApiMapper.ToViewModel).ToArray();

        return Ok(viewModels);
    }

    /// <summary>
    /// 新增一筆交易。損益、R 值、持倉時間由後端計算。
    /// </summary>
    /// <param name="parameter">新增交易參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>建立後的交易。</returns>
    /// <response code="201">建立成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="404">帳戶不存在或不屬於目前使用者。</response>
    /// <response code="409">相同 requestId 已用於不同內容，或先前建立的紀錄已編輯或刪除。</response>
    [HttpPost]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(typeof(TradeViewModel), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<TradeViewModel>> CreateTradeAsync(
        [FromBody] CreateTradeParameter parameter,
        CancellationToken cancellationToken)
    {
        var validationResult = await _createValidator.ValidateAsync(parameter, cancellationToken);
        if (validationResult.IsValid is false)
        {
            return ValidationProblemFrom(validationResult);
        }

        var info = ApiMapper.ToInfo(parameter);
        info.UserId = CurrentUserId;
        var dto = await _tradeService.CreateTradeAsync(info, cancellationToken, parameter.RequestId);
        if (dto is null)
        {
            return NotFound();
        }
        var viewModel = ApiMapper.ToViewModel(dto);

        return Created($"/api/trades/{viewModel.Id}", viewModel);
    }

    /// <summary>
    /// 批次匯入交易，逐列可指定本人其他目的帳戶。任一目的帳戶不屬於本人時整批不寫入。
    /// </summary>
    /// <param name="parameter">匯入參數（帳戶 ID 與交易列）。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>匯入結果（新增筆數）。</returns>
    /// <response code="200">匯入成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="404">帳戶不存在或不屬於目前使用者。</response>
    /// <response code="409">相同 requestId 已用於不同內容，或先前建立的紀錄已編輯或刪除。</response>
    [HttpPost("import")]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(typeof(ImportResultViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ImportResultViewModel>> ImportTradesAsync(
        [FromBody] ImportTradesParameter parameter,
        CancellationToken cancellationToken)
    {
        var validationResult = await _importValidator.ValidateAsync(parameter, cancellationToken);
        if (validationResult.IsValid is false)
        {
            return ValidationProblemFrom(validationResult);
        }

        var infos = parameter.Trades.Select(ApiMapper.ToInfo).ToList();
        var result = await _tradeService.ImportTradesAsync(CurrentUserId, parameter.AccountId, infos, cancellationToken, parameter.RequestId);
        if (result is null)
        {
            return NotFound();
        }

        return Ok(new ImportResultViewModel
        {
            Imported = result.Imported,
            CatalogTags = result.CatalogTags,
            UnmatchedRowCount = result.UnmatchedRowCount,
            UnmatchedSymbols = result.UnmatchedSymbols,
        });
    }

    /// <summary>
    /// 更新指定交易。<c>accountId</c> 為選填的搬移目標（不送＝沿用原帳戶）。
    /// </summary>
    /// <param name="id">交易 ID。</param>
    /// <param name="parameter">編輯交易參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>更新後的交易（與 <c>GET /api/trades</c> 的單筆形狀相同）。</returns>
    /// <remarks>
    /// 交易筆記（<c>trade_journals</c>）以 <c>trade_id</c> 綁定交易（Migration 0029），改帳戶／商品／日期
    /// 筆記都自動跟著這筆交易，**不會**因此衝突或搬移，所以本端點沒有 409、回應也沒有 <c>journalMoved</c>
    /// （逐筆交易筆記計畫 S2 的刻意合約變更）。凍結的舊日記（<c>journal_entries</c>）不隨編輯移動。
    /// </remarks>
    /// <response code="200">更新成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="404">找不到交易，或指定的帳戶不存在／不屬於目前使用者。</response>
    [HttpPut("{id:long}")]
    [ProducesResponseType(typeof(TradeViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<TradeViewModel>> UpdateTradeAsync(
        long id,
        [FromBody] UpdateTradeParameter parameter,
        CancellationToken cancellationToken)
    {
        var validationResult = await _updateValidator.ValidateAsync(parameter, cancellationToken);
        if (validationResult.IsValid is false)
        {
            return ValidationProblemFrom(validationResult);
        }

        var info = ApiMapper.ToInfo(parameter);
        info.UserId = CurrentUserId;
        var result = await _tradeService.UpdateTradeAsync(id, info, cancellationToken);
        if (result.Outcome == UpdateTradeOutcome.NotFound)
        {
            // 「交易不存在」與「帳戶不是你的／不存在」逐字相同的回應（防帳戶列舉 oracle）。
            return NotFound();
        }

        return Ok(result.Trade is null ? null : ApiMapper.ToViewModel(result.Trade));
    }

    /// <summary>
    /// 取得本人**全部歷史**交易的平均虧損，供前端計算 R 值（R = 該筆損益 ÷ 平均虧損）。
    /// </summary>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>平均虧損與虧損交易筆數。</returns>
    /// <remarks>
    /// **本端點刻意不接受任何篩選參數**（帳戶、日期都不接）。R 的分母必須是「該使用者全部歷史」，
    /// 一旦可被篩選，R 就會隨著畫面上的帳戶或日期選取而變動——同一筆交易在不同檢視顯示不同的 R。
    /// 讓它在**契約上就無法被篩選**，比在文件裡叮嚀可靠。
    ///
    /// 一筆虧損都沒有時 <c>averageLoss</c> 為 <c>null</c>（不是 0、不省略欄位），
    /// 呼叫端應依 <c>losingTradeCount</c> 判斷要顯示 R 還是「—」。
    /// </remarks>
    /// <response code="200">查詢成功。</response>
    [HttpGet("average-loss")]
    [ProducesResponseType(typeof(AverageLossViewModel), StatusCodes.Status200OK)]
    public async Task<ActionResult<AverageLossViewModel>> GetAverageLossAsync(CancellationToken cancellationToken)
    {
        var dto = await _tradeService.GetAverageLossAsync(CurrentUserId, cancellationToken);
        return Ok(new AverageLossViewModel
        {
            AverageLoss = dto.AverageLoss,
            LosingTradeCount = dto.LosingTradeCount,
        });
    }

    /// <summary>
    /// 刪除指定交易。
    /// </summary>
    /// <param name="id">交易 ID。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>刪除結果，含這筆交易的筆記是否一併被刪。</returns>
    /// <remarks>
    /// 這筆交易的交易筆記（<c>trade_journals</c>）由外鍵 cascade 一併刪除；同日同商品的其他交易、
    /// 其他交易的筆記、以及每日總結都不受影響。
    /// 回應的 <c>journalDeleted</c> 表示「這筆交易刪除前有沒有交易筆記」（在刪除的同一 transaction 內、
    /// DELETE 之前查），讓前端能照實顯示——沒有筆記時說「筆記已一併刪除」就是在騙人。
    /// （逐筆交易筆記計畫 S2 起的語意；先前為「同鍵已無其他交易時才刪商品×日日記」。）
    /// </remarks>
    /// <response code="200">刪除成功，內容說明這筆交易的筆記是否一併被刪。</response>
    /// <response code="404">找不到交易。</response>
    [HttpDelete("{id:long}")]
    [ProducesResponseType(typeof(DeleteTradeViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<DeleteTradeViewModel>> DeleteTradeAsync(long id, CancellationToken cancellationToken)
    {
        var result = await _tradeService.DeleteTradeAsync(id, CurrentUserId, cancellationToken);
        if (result.Deleted is false)
        {
            return NotFound();
        }

        return Ok(new DeleteTradeViewModel { JournalDeleted = result.JournalDeleted });
    }
}
