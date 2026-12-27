using System.Reflection;
using System.Security.Claims;
using Chi.TradeLog.Api.Filters;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Routing;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Routing;
using Xunit;

namespace Chi.TradeLog.Tests.Auth;

/// <summary>
/// 示範帳號唯讀展示模式的封鎖行為與**豁免清單守衛**。
/// </summary>
public class DemoAccountWriteFilterTests
{
    /// <summary>
    /// 目前唯一允許示範帳號呼叫的非 GET 端點。
    /// <para>
    /// <b>這份清單是刻意寫死的。</b>任何人替端點加上 <c>[AllowDemoAccount]</c> 都會讓本測試變紅，
    /// 強迫有人真的看過「在唯讀展示模式上開一個洞」這個決定，而不是為了讓功能動起來順手加。
    /// </para>
    /// </summary>
    private static readonly string[] AllowedDemoActions = ["RefreshAsync"];

    [Theory]
    [InlineData("POST")]
    [InlineData("PUT")]
    [InlineData("DELETE")]
    [InlineData("PATCH")]
    public async Task BlocksWrite_ForDemoAccount(string method)
    {
        var context = CreateContext(method, isDemo: true, allowDemo: false);

        await new DemoAccountWriteFilter().OnAuthorizationAsync(context);

        context.Result.Should().BeOfType<ObjectResult>()
            .Which.StatusCode.Should().Be(StatusCodes.Status403Forbidden);
    }

    [Theory]
    [InlineData("GET")]
    [InlineData("HEAD")]
    [InlineData("OPTIONS")]
    public async Task AllowsRead_ForDemoAccount(string method)
    {
        var context = CreateContext(method, isDemo: true, allowDemo: false);

        await new DemoAccountWriteFilter().OnAuthorizationAsync(context);

        context.Result.Should().BeNull("示範帳號仍然必須能瀏覽全部資料");
    }

    /// <summary>
    /// 一般使用者的寫入不得被誤擋——封鎖只針對 demo 身分。
    /// </summary>
    [Fact]
    public async Task DoesNotBlock_ForNonDemoAccount()
    {
        var context = CreateContext("POST", isDemo: false, allowDemo: false);

        await new DemoAccountWriteFilter().OnAuthorizationAsync(context);

        context.Result.Should().BeNull();
    }

    /// <summary>
    /// 未認證請求（登入、註冊）沒有 demo claim，不受影響。
    /// </summary>
    [Fact]
    public async Task DoesNotBlock_AnonymousRequest()
    {
        var context = CreateContext("POST", isDemo: null, allowDemo: false);

        await new DemoAccountWriteFilter().OnAuthorizationAsync(context);

        context.Result.Should().BeNull();
    }

    [Fact]
    public async Task DoesNotBlock_WhenActionIsExplicitlyAllowed()
    {
        var context = CreateContext("POST", isDemo: true, allowDemo: true);

        await new DemoAccountWriteFilter().OnAuthorizationAsync(context);

        context.Result.Should().BeNull();
    }

    /// <summary>
    /// <b>fail-closed 守衛</b>：列舉整個 Api 組件的所有非 GET action，斷言帶
    /// <c>[AllowDemoAccount]</c> 的**恰好**等於 <see cref="AllowedDemoActions"/>。
    /// <para>
    /// 因為封鎖是全域 filter，新增的寫入端點會自動被涵蓋、不需要任何人記得做事；
    /// 真正的風險是有人加豁免。這條測試讓「加豁免」必須經過人看過。
    /// </para>
    /// </summary>
    [Fact]
    public void ExemptionList_MatchesExactly()
    {
        var writeActions = FindWriteActions();

        // 先確認反射真的找到東西——若選取邏輯壞掉回傳空集合，下面的比對會假綠。
        writeActions.Should().HaveCountGreaterThan(
            15, "Api 組件應有十多個非 GET 端點；數量過少代表反射選取邏輯壞了，這條測試會變成假綠");

        var exempt = writeActions
            .Where(m => m.GetCustomAttribute<AllowDemoAccountAttribute>(inherit: true) is not null)
            .Select(m => m.Name)
            .OrderBy(name => name)
            .ToArray();

        exempt.Should().BeEquivalentTo(
            AllowedDemoActions,
            "豁免清單是刻意寫死的資安決定；要新增豁免請先確認該端點真的不修改任何業務資料，"
            + "並同步更新 AllowDemoAccountAttribute 的文件");
    }

    /// <summary>
    /// 找出 Api 組件內所有「非 GET」的 controller action。
    /// </summary>
    private static List<MethodInfo> FindWriteActions()
    {
        var apiAssembly = typeof(AllowDemoAccountAttribute).Assembly;
        var controllers = apiAssembly.GetTypes()
            .Where(t => typeof(ControllerBase).IsAssignableFrom(t) && t.IsAbstract is false);

        var actions = new List<MethodInfo>();
        foreach (var controller in controllers)
        {
            foreach (var method in controller.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly))
            {
                var httpAttributes = method.GetCustomAttributes()
                    .OfType<IActionHttpMethodProvider>()
                    .SelectMany(a => a.HttpMethods)
                    .ToArray();

                if (httpAttributes.Length == 0)
                {
                    continue;
                }

                if (httpAttributes.All(m => HttpMethods.IsGet(m) || HttpMethods.IsHead(m) || HttpMethods.IsOptions(m)))
                {
                    continue;
                }

                actions.Add(method);
            }
        }

        return actions;
    }

    /// <summary>
    /// 組出 filter 所需的最小 <see cref="AuthorizationFilterContext"/>。
    /// </summary>
    private static AuthorizationFilterContext CreateContext(string method, bool? isDemo, bool allowDemo)
    {
        var httpContext = new DefaultHttpContext();
        httpContext.Request.Method = method;

        if (isDemo is not null)
        {
            var claims = new List<Claim> { new("sub", "1"), new("demo", isDemo.Value ? "true" : "false") };
            httpContext.User = new ClaimsPrincipal(new ClaimsIdentity(claims, "Test"));
        }

        var methodInfo = allowDemo
            ? typeof(ExemptSample).GetMethod(nameof(ExemptSample.Action))!
            : typeof(NormalSample).GetMethod(nameof(NormalSample.Action))!;

        var descriptor = new ControllerActionDescriptor
        {
            MethodInfo = methodInfo,
            ControllerTypeInfo = methodInfo.DeclaringType!.GetTypeInfo(),
        };

        return new AuthorizationFilterContext(
            new ActionContext(httpContext, new RouteData(), descriptor),
            []);
    }

    private class NormalSample
    {
        public void Action()
        {
        }
    }

    private class ExemptSample
    {
        [AllowDemoAccount]
        public void Action()
        {
        }
    }
}
