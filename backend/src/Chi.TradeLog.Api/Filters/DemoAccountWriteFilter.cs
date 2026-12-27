using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Chi.TradeLog.Api.Filters;

/// <summary>
/// 全域封鎖示範帳號的所有寫入請求（唯讀展示模式）。
/// <para>
/// 訪客共用公開帳號，所有修改都必須明確拒絕。
/// 除了展示站的路由與資料庫權限，這裡仍保留應用層防線。
/// </para>
/// <para>
/// <b>為什麼做成全域 filter 而不是逐一在端點加檢查</b>：目前有 18 個非 GET 端點，
/// 逐一加就等於每次新增端點都得有人記得加一次——那正是 #20（日記漏驗帳戶歸屬）的失敗模式。
/// 做成全域 fail-closed 之後，**未來新增的寫入端點自動被涵蓋，不需要任何人記得做事**；
/// 要開洞則必須明確加上 <see cref="AllowDemoAccountAttribute"/>，而那會讓豁免清單的測試變紅。
/// </para>
/// </summary>
public class DemoAccountWriteFilter : IAsyncAuthorizationFilter
{
    /// <summary>
    /// 視為「不修改資料」而放行的 HTTP 方法。
    /// </summary>
    private static readonly HashSet<string> ReadOnlyMethods = new(StringComparer.OrdinalIgnoreCase)
    {
        HttpMethods.Get, HttpMethods.Head, HttpMethods.Options, HttpMethods.Trace,
    };

    /// <summary>
    /// 判斷是否為示範帳號的寫入請求，是則以 403 中止。
    /// </summary>
    public Task OnAuthorizationAsync(AuthorizationFilterContext context)
    {
        if (ReadOnlyMethods.Contains(context.HttpContext.Request.Method))
        {
            return Task.CompletedTask;
        }

        // 未認證的請求沒有 demo claim（例如登入、註冊），一律不受本 filter 影響。
        if (context.HttpContext.User?.FindFirst("demo")?.Value != "true")
        {
            return Task.CompletedTask;
        }

        if (HasAllowDemoAccount(context))
        {
            return Task.CompletedTask;
        }

        context.Result = new ObjectResult(new ProblemDetails
        {
            Title = "示範帳號為唯讀展示模式",
            Detail = "這是公開的示範帳號，僅供瀏覽，不能新增或修改資料"
                     + "（否則展示資料會被個別訪客改動或刪除）。想自己動手試，請另行註冊帳號。",
            Status = StatusCodes.Status403Forbidden,
        })
        {
            StatusCode = StatusCodes.Status403Forbidden,
        };

        return Task.CompletedTask;
    }

    /// <summary>
    /// 檢查目標 action 或其 controller 是否標記了 <see cref="AllowDemoAccountAttribute"/>。
    /// </summary>
    private static bool HasAllowDemoAccount(AuthorizationFilterContext context)
    {
        if (context.ActionDescriptor is not ControllerActionDescriptor descriptor)
        {
            return false;
        }

        return descriptor.MethodInfo.GetCustomAttributes(typeof(AllowDemoAccountAttribute), inherit: true).Length > 0
            || descriptor.ControllerTypeInfo
                .GetCustomAttributes(typeof(AllowDemoAccountAttribute), inherit: true).Length > 0;
    }
}
