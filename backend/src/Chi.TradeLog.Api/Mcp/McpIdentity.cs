using System.Security.Claims;
using Chi.TradeLog.Api.Authentication;
using Chi.TradeLog.Common.Models;
using ModelContextProtocol;

namespace Chi.TradeLog.Api.Mcp;

/// <summary>
/// MCP 工具共用的身分檢查：取得使用者、擋示範帳號、擋只同意讀取的 OAuth 連線。
/// 全域 <c>DemoAccountWriteFilter</c> 只掛在 MVC，所以每個寫入工具都要自己呼叫這裡。
/// </summary>
public static class McpIdentity
{
    /// <summary>
    /// 取得驗證後的使用者 ID；沒有有效身分時丟出工具錯誤。
    /// </summary>
    public static long RequireUserId(ClaimsPrincipal? user)
    {
        var sub = user?.FindFirst("sub")?.Value;
        if (long.TryParse(sub, out var userId) is false || userId <= 0)
        {
            throw new McpException("未驗證的請求。");
        }

        return userId;
    }

    /// <summary>
    /// 示範帳號為唯讀展示模式，寫入工具一律拒絕。
    /// </summary>
    public static void RejectDemo(ClaimsPrincipal user)
    {
        if (user.FindFirst("demo")?.Value == "true")
        {
            throw new McpException("示範帳號為唯讀展示模式，無法寫入。");
        }
    }

    /// <summary>
    /// OAuth 連線只同意讀取時，不能寫入。個人存取金鑰不分範圍（建立金鑰本身就代表同意讀寫）。
    /// </summary>
    public static void RequireWriteScope(ClaimsPrincipal user)
    {
        if (user.HasClaim(ApiTokenAuthenticationHandler.TokenTypeClaim, OAuthTokenAuthenticationHandler.TokenTypeValue) is false)
        {
            return;
        }

        var scopes = (user.FindFirst(OAuthTokenAuthenticationHandler.ScopeClaim)?.Value ?? string.Empty)
            .Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (scopes.Contains(OAuthScopes.Write) is false)
        {
            throw new McpException("這個連線只同意讀取，不能寫入（新增交易、筆記、總結或修改交易）。請在 Claude 重新連線並允許寫入。");
        }
    }
}
