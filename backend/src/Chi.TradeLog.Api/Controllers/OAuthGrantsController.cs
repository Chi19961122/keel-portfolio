using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Services.OAuth;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// 設定頁「已連線的應用程式」：列出與中斷以 OAuth 連上 Keel 的 AI 應用程式。只接受登入 JWT。
/// </summary>
[Route("api/settings/oauth-grants")]
[Authorize]
public class OAuthGrantsController : ApiControllerBase
{
    private readonly IOAuthService _oauthService;

    /// <summary>
    /// 建立已連線應用程式 Controller。
    /// </summary>
    public OAuthGrantsController(IOAuthService oauthService)
    {
        _oauthService = oauthService;
    }

    /// <summary>
    /// 列出目前有效的連線，新的在前。
    /// </summary>
    [HttpGet]
    [ProducesResponseType(typeof(IReadOnlyList<OAuthGrantViewModel>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<OAuthGrantViewModel>>> ListAsync(CancellationToken cancellationToken)
    {
        var grants = await _oauthService.ListGrantsAsync(CurrentUserId, cancellationToken);
        return Ok(grants.Select(ApiMapper.ToViewModel).ToArray());
    }

    /// <summary>
    /// 中斷一個連線；該連線的所有通行證立即失效。不存在或不屬於自己時回 404。
    /// </summary>
    [HttpDelete("{id:long}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> RevokeAsync(long id, CancellationToken cancellationToken)
    {
        var revoked = await _oauthService.RevokeGrantAsync(CurrentUserId, id, cancellationToken);
        return revoked ? NoContent() : NotFound();
    }
}
