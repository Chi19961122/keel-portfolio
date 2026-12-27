using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Services.AccountTransactions;
using FluentValidation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// 資金帳本流水（買帳號成本／出金）查詢與維護 API。
/// <para>
/// 所有端點一律以 JWT 的使用者為範圍；查不到或不屬於本人的流水一律回 404
/// （不以 403 區分，避免洩漏他人資料是否存在）。
/// </para>
/// </summary>
[Route("api/[controller]")]
[Authorize]
public class TransactionsController : ApiControllerBase
{
    private readonly IAccountTransactionService _transactionService;
    private readonly IValidator<CreateTransactionParameter> _createValidator;
    private readonly IValidator<UpdateTransactionParameter> _updateValidator;

    /// <summary>
    /// 建立資金帳本 Controller。
    /// </summary>
    public TransactionsController(
        IAccountTransactionService transactionService,
        IValidator<CreateTransactionParameter> createValidator,
        IValidator<UpdateTransactionParameter> updateValidator)
    {
        _transactionService = transactionService;
        _createValidator = createValidator;
        _updateValidator = updateValidator;
    }

    /// <summary>
    /// 查詢資金帳本流水，依發生日期由新到舊排序；未帶帳戶時回傳全部。
    /// </summary>
    /// <param name="parameter">查詢參數（可選帳戶 ID 清單）。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>符合條件的流水清單。</returns>
    /// <response code="200">查詢成功。</response>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<AccountTransactionViewModel>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<AccountTransactionViewModel>>> GetTransactionsAsync(
        [FromQuery] TransactionQueryParameter parameter,
        CancellationToken cancellationToken)
    {
        var info = ApiMapper.ToInfo(parameter);
        info.UserId = CurrentUserId;
        var dtos = await _transactionService.GetTransactionsAsync(info, cancellationToken);
        return Ok(dtos.Select(ApiMapper.ToViewModel).ToArray());
    }

    /// <summary>
    /// 取得單筆資金帳本流水。
    /// </summary>
    /// <param name="id">流水 ID。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>流水資料。</returns>
    /// <response code="200">查詢成功。</response>
    /// <response code="404">找不到流水，或該流水不屬於目前使用者。</response>
    [HttpGet("{id:long}")]
    [ProducesResponseType(typeof(AccountTransactionViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<AccountTransactionViewModel>> GetTransactionAsync(long id, CancellationToken cancellationToken)
    {
        var dto = await _transactionService.GetTransactionAsync(id, CurrentUserId, cancellationToken);
        if (dto is null)
        {
            return NotFound();
        }

        return Ok(ApiMapper.ToViewModel(dto));
    }

    /// <summary>
    /// 新增一筆資金帳本流水。金額請填正數，入庫符號由後端依類型決定（費用為負、payout 為正）。
    /// </summary>
    /// <param name="parameter">新增流水參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>建立後的流水。</returns>
    /// <response code="201">建立成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="404">帳戶不存在或不屬於目前使用者。</response>
    /// <response code="409">相同 requestId 已用於不同內容，或先前建立的紀錄已編輯或刪除。</response>
    [HttpPost]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(typeof(AccountTransactionViewModel), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<AccountTransactionViewModel>> CreateTransactionAsync(
        [FromBody] CreateTransactionParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _createValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var info = ApiMapper.ToInfo(parameter);
        info.UserId = CurrentUserId;
        var (outcome, dto) = await _transactionService.CreateTransactionAsync(info, cancellationToken, parameter.RequestId);
        if (outcome == AccountTransactionMutationResult.StageNotAllowed)
        {
            return StageNotAllowed(info.Type);
        }
        if (outcome != AccountTransactionMutationResult.Ok || dto is null)
        {
            return NotFound();
        }

        var viewModel = ApiMapper.ToViewModel(dto);
        return Created($"/api/transactions/{viewModel.Id}", viewModel);
    }

    /// <summary>
    /// 更新指定資金帳本流水（所屬帳戶不隨編輯變更）。
    /// </summary>
    /// <param name="id">流水 ID。</param>
    /// <param name="parameter">編輯流水參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>更新後的流水。</returns>
    /// <response code="200">更新成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="404">找不到流水，或該流水不屬於目前使用者。</response>
    [HttpPut("{id:long}")]
    [ProducesResponseType(typeof(AccountTransactionViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<AccountTransactionViewModel>> UpdateTransactionAsync(
        long id,
        [FromBody] UpdateTransactionParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _updateValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var info = ApiMapper.ToInfo(parameter);
        info.UserId = CurrentUserId;
        var (outcome, dto) = await _transactionService.UpdateTransactionAsync(id, info, cancellationToken);
        if (outcome == AccountTransactionMutationResult.StageNotAllowed)
        {
            return StageNotAllowed(info.Type);
        }
        if (outcome != AccountTransactionMutationResult.Ok || dto is null)
        {
            return NotFound();
        }

        return Ok(ApiMapper.ToViewModel(dto));
    }

    /// <summary>
    /// 帳戶階段與流水類型不相容時的統一回應（409）。
    /// 訊息要說得出「為什麼不行」與「怎麼做才對」——這是使用者選錯了，不是系統壞了。
    /// </summary>
    private ObjectResult StageNotAllowed(string type)
    {
        var detail = string.Equals(type, AccountTransactionTypes.Payout, StringComparison.Ordinal)
            ? "此帳戶目前處於「評估中（Evaluation）」階段，不能記錄出金。"
              + "出金要通過評估、帳戶轉為「資助中（Funded）」之後才會發生。"
              + "若這筆出金確實已入帳，請先到 Settings 把該帳戶的階段改為 Funded，再重新記錄。"
            : "此類型的帳目不能記在該帳戶目前的階段上。";

        return Conflict(new ProblemDetails
        {
            Title = "帳戶階段與帳目類型不符",
            Detail = detail,
            Status = StatusCodes.Status409Conflict,
        });
    }

    /// <summary>
    /// 刪除指定資金帳本流水。
    /// </summary>
    /// <param name="id">流水 ID。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">刪除成功。</response>
    /// <response code="404">找不到流水，或該流水不屬於目前使用者。</response>
    [HttpDelete("{id:long}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteTransactionAsync(long id, CancellationToken cancellationToken)
    {
        var deleted = await _transactionService.DeleteTransactionAsync(id, CurrentUserId, cancellationToken);
        return deleted ? NoContent() : NotFound();
    }
}
