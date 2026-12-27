using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Services.OAuth;
using FluentValidation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// MCP OAuth 同意頁的後端（只接受登入 JWT）：檢查授權請求、使用者按「允許」發授權碼、按「拒絕」回 access_denied。
/// 前端頁面在 <c>/oauth/authorize</c>，把 Claude 帶來的查詢參數原樣轉交這裡。
/// 示範帳號的允許與拒絕（POST）由全域 <c>DemoAccountWriteFilter</c> 擋下，服務層也會再擋一次允許。
/// </summary>
[Route("api/oauth/authorize")]
[Authorize]
public class OAuthAuthorizeController : ApiControllerBase
{
    private readonly IOAuthService _oauthService;
    private readonly IValidator<OAuthAuthorizeParameter> _validator;

    /// <summary>
    /// 建立 OAuth 同意 Controller。
    /// </summary>
    public OAuthAuthorizeController(IOAuthService oauthService, IValidator<OAuthAuthorizeParameter> validator)
    {
        _oauthService = oauthService;
        _validator = validator;
    }

    /// <summary>
    /// 檢查授權請求，回傳同意頁要顯示的應用程式名稱、回呼主機與權限；無效時 <c>isValid=false</c> 並附錯誤。
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(OAuthAuthorizationPreviewViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<ActionResult<OAuthAuthorizationPreviewViewModel>> PreviewAsync(
        [FromQuery] OAuthAuthorizeParameter parameter,
        CancellationToken cancellationToken)
    {
        var validationResult = await _validator.ValidateAsync(parameter, cancellationToken);
        if (validationResult.IsValid is false)
        {
            return ValidationProblemFrom(validationResult);
        }

        var preview = await _oauthService.PreviewAsync(ApiMapper.ToInfo(parameter), cancellationToken);
        return Ok(ApiMapper.ToViewModel(preview));
    }

    /// <summary>
    /// 使用者按「允許」：回傳要導向的回呼網址（帶一次性授權碼）。請求無效時回 400 與檢查結果；示範帳號回 403。
    /// </summary>
    [HttpPost("approve")]
    [ProducesResponseType(typeof(OAuthRedirectViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(OAuthAuthorizationPreviewViewModel), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public async Task<ActionResult> ApproveAsync([FromBody] OAuthAuthorizeParameter parameter, CancellationToken cancellationToken)
    {
        var validationResult = await _validator.ValidateAsync(parameter, cancellationToken);
        if (validationResult.IsValid is false)
        {
            return ValidationProblemFrom(validationResult);
        }

        var isDemo = User.FindFirst("demo")?.Value == "true";
        var result = await _oauthService.ApproveAsync(
            CurrentUserId, isDemo, ApiMapper.ToInfo(parameter), cancellationToken);

        if (result.IsDemoAccount)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ProblemDetails
            {
                Title = "示範帳號不能連線 AI",
                Detail = "示範帳號為唯讀展示模式，請用自己的帳號登入後再連線。",
                Status = StatusCodes.Status403Forbidden,
            });
        }

        return result.Succeeded
            ? Ok(new OAuthRedirectViewModel { RedirectUrl = result.RedirectUrl! })
            : BadRequest(result.Preview is null ? null : ApiMapper.ToViewModel(result.Preview));
    }

    /// <summary>
    /// 使用者按「拒絕」：回傳帶 access_denied 的回呼網址。請求無效時回 400 與檢查結果。
    /// </summary>
    [HttpPost("deny")]
    [ProducesResponseType(typeof(OAuthRedirectViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(OAuthAuthorizationPreviewViewModel), StatusCodes.Status400BadRequest)]
    public async Task<ActionResult> DenyAsync([FromBody] OAuthAuthorizeParameter parameter, CancellationToken cancellationToken)
    {
        var validationResult = await _validator.ValidateAsync(parameter, cancellationToken);
        if (validationResult.IsValid is false)
        {
            return ValidationProblemFrom(validationResult);
        }

        var result = await _oauthService.DenyAsync(ApiMapper.ToInfo(parameter), cancellationToken);
        return result.Succeeded
            ? Ok(new OAuthRedirectViewModel { RedirectUrl = result.RedirectUrl! })
            : BadRequest(result.Preview is null ? null : ApiMapper.ToViewModel(result.Preview));
    }
}
