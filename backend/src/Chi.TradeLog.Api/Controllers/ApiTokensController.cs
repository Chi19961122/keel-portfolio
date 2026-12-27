using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Services.ApiTokens;
using FluentValidation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// 個人存取金鑰管理（給 AI 工具連 MCP 用）。只接受登入 JWT：金鑰本身不能用來建立或撤銷金鑰。
/// 示範帳號的建立與撤銷由全域 <c>DemoAccountWriteFilter</c> 擋下。
/// </summary>
[Route("api/settings/api-tokens")]
[Authorize]
public class ApiTokensController : ApiControllerBase
{
    private readonly IApiTokenService _apiTokenService;
    private readonly IValidator<CreateApiTokenParameter> _createValidator;

    /// <summary>
    /// 建立個人存取金鑰 Controller。
    /// </summary>
    public ApiTokensController(
        IApiTokenService apiTokenService,
        IValidator<CreateApiTokenParameter> createValidator)
    {
        _apiTokenService = apiTokenService;
        _createValidator = createValidator;
    }

    /// <summary>
    /// 列出目前有效的金鑰（不含明文）。
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<ApiTokenViewModel>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<ApiTokenViewModel>>> ListAsync(CancellationToken cancellationToken)
    {
        var dtos = await _apiTokenService.ListAsync(CurrentUserId, cancellationToken);
        return Ok(dtos.Select(ApiMapper.ToViewModel).ToArray());
    }

    /// <summary>
    /// 建立一把金鑰；回應中的 <c>token</c> 是唯一一次看得到的明文。有效金鑰達上限時回 409。
    /// </summary>
    [HttpPost]
    [ProducesResponseType(typeof(CreatedApiTokenViewModel), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<CreatedApiTokenViewModel>> CreateAsync(
        [FromBody] CreateApiTokenParameter parameter,
        CancellationToken cancellationToken)
    {
        var validationResult = await _createValidator.ValidateAsync(parameter, cancellationToken);
        if (validationResult.IsValid is false)
        {
            return ValidationProblemFrom(validationResult);
        }

        var result = await _apiTokenService.CreateAsync(CurrentUserId, parameter.Name, cancellationToken);
        if (result.Outcome == CreateApiTokenOutcome.LimitReached)
        {
            return Conflict(new ProblemDetails
            {
                Title = "金鑰數量已達上限",
                Detail = $"最多同時保有 {ApiTokenService.MaxActiveTokens} 把金鑰，請先撤銷不用的金鑰。",
                Status = StatusCodes.Status409Conflict,
            });
        }

        var token = result.Token!;
        var viewModel = new CreatedApiTokenViewModel
        {
            Id = token.Id,
            Name = token.Name,
            TokenPrefix = token.TokenPrefix,
            CreatedAt = token.CreatedAt,
            LastUsedAt = token.LastUsedAt,
            Token = result.PlainText!,
        };
        return Created($"/api/settings/api-tokens/{token.Id}", viewModel);
    }

    /// <summary>
    /// 撤銷一把金鑰；撤銷後立即失效。不存在或不屬於自己時回 404。
    /// </summary>
    [HttpDelete("{id:long}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RevokeAsync(long id, CancellationToken cancellationToken)
    {
        var revoked = await _apiTokenService.RevokeAsync(CurrentUserId, id, cancellationToken);
        return revoked ? NoContent() : NotFound();
    }
}
