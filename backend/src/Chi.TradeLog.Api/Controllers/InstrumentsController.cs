using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Services.Instruments;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// 期貨商品規格查詢 API。
/// 規格為全域共用資料（非 user-scoped），但仍與全站一致要求登入，不開匿名端點。
/// </summary>
[Route("api/[controller]")]
[Authorize]
public class InstrumentsController : ApiControllerBase
{
    private readonly IInstrumentService _instrumentService;

    /// <summary>
    /// 建立商品規格 Controller。
    /// </summary>
    public InstrumentsController(IInstrumentService instrumentService)
    {
        _instrumentService = instrumentService;
    }

    /// <summary>
    /// 取得全部期貨商品規格（代號、名稱、point value、tick size、來回手續費），依代號排序。
    /// </summary>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>商品規格清單。</returns>
    /// <response code="200">查詢成功。</response>
    /// <response code="401">未通過認證。</response>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<InstrumentViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<IReadOnlyList<InstrumentViewModel>>> GetInstrumentsAsync(CancellationToken cancellationToken)
    {
        var dtos = await _instrumentService.GetInstrumentsAsync(cancellationToken);
        return Ok(dtos.Select(ApiMapper.ToViewModel).ToArray());
    }
}
