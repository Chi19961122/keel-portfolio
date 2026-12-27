using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Services.Settings;
using FluentValidation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// 應用程式設定（平台/帳戶、標籤）查詢與維護 API。
/// </summary>
[Route("api/[controller]")]
[Authorize]
public class SettingsController : ApiControllerBase
{
    private readonly ISettingsService _settingsService;
    private readonly IValidator<CreatePlatformParameter> _platformValidator;
    private readonly IValidator<CreateAccountParameter> _accountValidator;
    private readonly IValidator<UpdateAccountParameter> _updateAccountValidator;
    private readonly IValidator<AddTagParameter> _tagValidator;
    private readonly IValidator<RenameParameter> _renameValidator;

    /// <summary>
    /// 建立設定 Controller。
    /// </summary>
    public SettingsController(
        ISettingsService settingsService,
        IValidator<CreatePlatformParameter> platformValidator,
        IValidator<CreateAccountParameter> accountValidator,
        IValidator<UpdateAccountParameter> updateAccountValidator,
        IValidator<AddTagParameter> tagValidator,
        IValidator<RenameParameter> renameValidator)
    {
        _settingsService = settingsService;
        _platformValidator = platformValidator;
        _accountValidator = accountValidator;
        _updateAccountValidator = updateAccountValidator;
        _tagValidator = tagValidator;
        _renameValidator = renameValidator;
    }

    /// <summary>
    /// 取得彙總設定。
    /// </summary>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>設定資料。</returns>
    /// <response code="200">查詢成功。</response>
    [HttpGet]
    [ProducesResponseType(typeof(SettingsViewModel), StatusCodes.Status200OK)]
    public async Task<ActionResult<SettingsViewModel>> GetSettingsAsync(CancellationToken cancellationToken)
    {
        var dto = await _settingsService.GetSettingsAsync(CurrentUserId, cancellationToken);
        return Ok(ApiMapper.ToViewModel(dto));
    }

    /// <summary>
    /// 取得自己的紀律規則；未設定時 rules 為 null。
    /// </summary>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>規則 JSON。</returns>
    /// <response code="200">查詢成功。</response>
    [HttpGet("discipline")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<IActionResult> GetDisciplineRulesAsync(CancellationToken cancellationToken)
    {
        var rules = await _settingsService.GetDisciplineRulesAsync(CurrentUserId, cancellationToken);
        return Ok(new { rules });
    }

    /// <summary>
    /// 儲存自己的紀律規則（JSON 字串）。
    /// </summary>
    /// <param name="parameter">規則參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">儲存成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    [HttpPut("discipline")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> SaveDisciplineRulesAsync(
        [FromBody] SaveDisciplineRulesParameter parameter,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(parameter.Rules))
        {
            return Problem(statusCode: StatusCodes.Status400BadRequest, detail: "規則內容為必填。");
        }

        await _settingsService.SaveDisciplineRulesAsync(CurrentUserId, parameter.Rules, cancellationToken);
        return NoContent();
    }

    /// <summary>
    /// 新增平台。
    /// </summary>
    /// <param name="parameter">平台參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>建立後的平台。</returns>
    /// <response code="201">建立成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    [HttpPost("platforms")]
    [ProducesResponseType(typeof(PlatformViewModel), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<PlatformViewModel>> CreatePlatformAsync(
        [FromBody] CreatePlatformParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _platformValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var info = ApiMapper.ToInfo(parameter);
        var dto = await _settingsService.CreatePlatformAsync(CurrentUserId, info, cancellationToken);
        return Created($"/api/settings/platforms/{dto.Id}", ApiMapper.ToViewModel(dto));
    }

    /// <summary>
    /// 更新平台名稱。
    /// </summary>
    /// <param name="id">平台 id。</param>
    /// <param name="parameter">改名參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">更新成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="404">找不到平台。</response>
    [HttpPut("platforms/{id}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RenamePlatformAsync(
        string id,
        [FromBody] RenameParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _renameValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var renamed = await _settingsService.RenamePlatformAsync(CurrentUserId, id, parameter.Name, cancellationToken);
        return renamed ? NoContent() : NotFound();
    }

    /// <summary>
    /// 更新帳戶（名稱與 prop firm 生命週期欄位）。
    /// 只帶名稱時其餘欄位維持不變（部分更新語意）。
    /// </summary>
    /// <param name="id">帳戶 id。</param>
    /// <param name="parameter">帳戶更新參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>更新後的帳戶。</returns>
    /// <response code="200">更新成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="404">找不到帳戶。</response>
    [HttpPut("accounts/{id}")]
    [ProducesResponseType(typeof(AccountViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<AccountViewModel>> UpdateAccountAsync(
        string id,
        [FromBody] UpdateAccountParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _updateAccountValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var info = ApiMapper.ToInfo(parameter);
        var dto = await _settingsService.UpdateAccountAsync(CurrentUserId, id, info, cancellationToken);
        if (dto is null)
        {
            return NotFound();
        }

        return Ok(ApiMapper.ToViewModel(dto));
    }

    /// <summary>
    /// 刪除平台（連同其帳戶）。底下任一帳戶仍有資金帳本流水或交易時拒絕刪除（409），
    /// 避免 platforms→accounts 的 CASCADE 連帶把金流紀錄帶走、或留下 UI 查不到的懸掛交易。
    /// 通過檢查後，底下帳戶**沒有交易的日記會被連帶刪除**；語意見
    /// <c>SettingsService.DeletePlatformAsync</c>。
    /// </summary>
    /// <param name="id">平台 id。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">刪除成功。</response>
    /// <response code="404">找不到平台。</response>
    /// <response code="409">底下帳戶仍有資金紀錄或交易紀錄。</response>
    [HttpDelete("platforms/{id}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> DeletePlatformAsync(string id, CancellationToken cancellationToken)
    {
        var result = await _settingsService.DeletePlatformAsync(CurrentUserId, id, cancellationToken);
        return result switch
        {
            DeleteResult.Deleted => NoContent(),
            DeleteResult.HasTransactions => Conflict(new ProblemDetails
            {
                Title = "平台底下帳戶仍有資金紀錄",
                Detail = "請先刪除該平台底下帳戶的資金紀錄，再刪除平台。",
                Status = StatusCodes.Status409Conflict,
            }),
            DeleteResult.HasTrades => Conflict(new ProblemDetails
            {
                Title = "平台底下帳戶仍有交易紀錄",
                Detail = "請先刪除該平台底下帳戶的交易紀錄，再刪除平台。",
                Status = StatusCodes.Status409Conflict,
            }),
            _ => NotFound(),
        };
    }

    /// <summary>
    /// 在指定平台下新增帳戶。
    /// </summary>
    /// <param name="platformId">平台 id。</param>
    /// <param name="parameter">帳戶參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>建立後的帳戶。</returns>
    /// <response code="201">建立成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="404">找不到平台。</response>
    [HttpPost("platforms/{platformId}/accounts")]
    [ProducesResponseType(typeof(AccountViewModel), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<AccountViewModel>> CreateAccountAsync(
        string platformId,
        [FromBody] CreateAccountParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _accountValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var info = ApiMapper.ToInfo(parameter);
        info.PlatformId = platformId;
        var dto = await _settingsService.CreateAccountAsync(CurrentUserId, info, cancellationToken);
        if (dto is null)
        {
            return NotFound();
        }
        return Created($"/api/settings/accounts/{dto.Id}", ApiMapper.ToViewModel(dto));
    }

    /// <summary>
    /// 刪除帳戶。該帳戶仍有資金帳本流水或交易紀錄時拒絕刪除（409），不靜默刪除金流與交易。
    /// 通過檢查後，該帳戶**沒有交易的日記會被連帶刪除**（否則帳戶消失後它們 UI 不可達）；
    /// 詳細語意見 <c>SettingsService.DeleteAccountAsync</c>。
    /// </summary>
    /// <param name="id">帳戶 id。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">刪除成功。</response>
    /// <response code="404">找不到帳戶。</response>
    /// <response code="409">該帳戶仍有資金紀錄或交易紀錄。</response>
    [HttpDelete("accounts/{id}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> DeleteAccountAsync(string id, CancellationToken cancellationToken)
    {
        var result = await _settingsService.DeleteAccountAsync(CurrentUserId, id, cancellationToken);
        return result switch
        {
            DeleteResult.Deleted => NoContent(),
            DeleteResult.HasTransactions => Conflict(new ProblemDetails
            {
                Title = "帳戶仍有資金紀錄",
                Detail = "請先刪除該帳戶的資金紀錄，再刪除帳戶。",
                Status = StatusCodes.Status409Conflict,
            }),
            DeleteResult.HasTrades => Conflict(new ProblemDetails
            {
                Title = "帳戶仍有交易紀錄",
                Detail = "請先刪除該帳戶的交易紀錄，再刪除帳戶。",
                Status = StatusCodes.Status409Conflict,
            }),
            _ => NotFound(),
        };
    }

    /// <summary>
    /// 新增標籤。
    /// </summary>
    /// <param name="parameter">標籤參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">新增成功（或已存在）。</response>
    /// <response code="400">參數驗證失敗。</response>
    [HttpPost("tags")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> AddTagAsync(
        [FromBody] AddTagParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _tagValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        await _settingsService.AddTagAsync(CurrentUserId, parameter.Tag, cancellationToken);
        return NoContent();
    }

    /// <summary>
    /// 用查詢參數刪除含斜線、井字號或相對路徑字元的標籤。保留原路由供舊用戶端使用。
    /// </summary>
    /// <param name="name">完整標籤名稱。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">刪除成功。</response>
    /// <response code="404">找不到標籤。</response>
    [HttpDelete("tags")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public Task<IActionResult> RemoveTagByNameAsync([FromQuery] string name, CancellationToken cancellationToken)
        => RemoveTagAsync(name, cancellationToken);

    /// <summary>
    /// 刪除標籤。
    /// </summary>
    /// <param name="name">標籤名稱。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">刪除成功。</response>
    /// <response code="404">找不到標籤。</response>
    [HttpDelete("tags/{name}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RemoveTagAsync(string name, CancellationToken cancellationToken)
    {
        var removed = await _settingsService.RemoveTagAsync(CurrentUserId, name, cancellationToken);
        return removed ? NoContent() : NotFound();
    }
}
