using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Options;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// OAuth 授權伺服器中繼資料（RFC 8414），讓 MCP 客戶端找到登入與換發端點。
/// Protected Resource Metadata（RFC 9728）由 MCP SDK 的驗證處理器提供，不在這裡。
/// </summary>
[ApiController]
[AllowAnonymous]
public class OAuthMetadataController : ControllerBase
{
    private readonly OAuthOptions _options;

    /// <summary>
    /// 建立 OAuth 中繼資料 Controller。
    /// </summary>
    public OAuthMetadataController(IOptions<OAuthOptions> options)
    {
        _options = options.Value;
    }

    /// <summary>
    /// 授權伺服器中繼資料。OAuth 未啟用（未設定 issuer）時回 404。
    /// </summary>
    [HttpGet("/.well-known/oauth-authorization-server")]
    [ProducesResponseType(typeof(AuthorizationServerMetadataViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public IActionResult GetAuthorizationServerMetadata()
    {
        if (_options.IsEnabled is false)
        {
            return NotFound();
        }

        var issuer = _options.NormalizedIssuer;
        return Ok(new AuthorizationServerMetadataViewModel
        {
            Issuer = issuer,
            AuthorizationEndpoint = issuer + "/oauth/authorize",
            TokenEndpoint = issuer + "/oauth/token",
            ScopesSupported = OAuthScopes.All,
            ResponseTypesSupported = ["code"],
            GrantTypesSupported = ["authorization_code", "refresh_token"],
            CodeChallengeMethodsSupported = ["S256"],
            TokenEndpointAuthMethodsSupported = ["none"],
            ClientIdMetadataDocumentSupported = true,
            AuthorizationResponseIssParameterSupported = true,
        });
    }
}
