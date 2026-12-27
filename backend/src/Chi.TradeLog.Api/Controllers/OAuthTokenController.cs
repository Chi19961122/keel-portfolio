using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Services.OAuth;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// MCP OAuth 換發端點（RFC 6749 §3.2）：公開客戶端不帶密鑰，靠 PKCE 與一次性授權碼、輪替的換發通行證保護。
/// 刻意不掛 <c>[ApiController]</c>：錯誤要回 OAuth 格式（<c>error</c>、<c>error_description</c>），不是 ProblemDetails；
/// 參數合法性依 OAuth 規格由 <c>OAuthService</c> 檢查，所以不另設 FluentValidation。
/// </summary>
[AllowAnonymous]
public class OAuthTokenController : ControllerBase
{
    private readonly IOAuthService _oauthService;

    /// <summary>
    /// 建立 OAuth 換發 Controller。
    /// </summary>
    public OAuthTokenController(IOAuthService oauthService)
    {
        _oauthService = oauthService;
    }

    /// <summary>
    /// 以授權碼換第一組通行證，或以換發通行證輪替。成功 200，失敗 400（OAuth 錯誤格式）。回應不得快取。
    /// </summary>
    [HttpPost("/oauth/token")]
    [Consumes("application/x-www-form-urlencoded")]
    [Produces("application/json")]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(OAuthTokenViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(OAuthErrorViewModel), StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> TokenAsync([FromForm] OAuthTokenParameter parameter, CancellationToken cancellationToken)
    {
        Response.Headers.CacheControl = "no-store";
        Response.Headers.Pragma = "no-cache";

        var result = await _oauthService.ExchangeAsync(ApiMapper.ToInfo(parameter), cancellationToken);
        if (result.Succeeded is false)
        {
            return BadRequest(new OAuthErrorViewModel { Error = result.Error!, ErrorDescription = result.ErrorDescription });
        }

        return Ok(new OAuthTokenViewModel
        {
            AccessToken = result.AccessToken!,
            ExpiresIn = result.ExpiresIn,
            RefreshToken = result.RefreshToken!,
            Scope = result.Scope ?? string.Empty,
        });
    }
}
