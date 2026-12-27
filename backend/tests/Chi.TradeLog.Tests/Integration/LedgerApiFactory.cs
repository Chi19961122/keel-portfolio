using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Tests.TestAuth;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 以真實資料庫為後端、以標頭指定身分的應用程式實例（repository 一律用真的）。
/// 環境設為 <c>Testing</c> 只為了略過啟動時的 migration（須事先套用最新 migration）。
/// </summary>
internal class LedgerApiFactory : WebApplicationFactory<ReferenceProgram>
{
    /// <summary>
    /// 強制連往整合測試專用資料庫，並透過測試標頭取得使用者。
    /// </summary>
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        // 用 UseSetting 而非 ConfigureAppConfiguration：Program.cs 在 builder.Build() 之前就把連線字串讀成區域變數，
        // ConfigureAppConfiguration 注入的值在那之後才套用，被測 API 會落回 appsettings.json 的 chitradelog，
        // 測試資料卻寫進 TRADELOG_TEST_DB，API 找不到資料回 404（CI 自 2026-08 起因此失敗）。UseSetting 在建構階段就生效。
        builder.UseSetting(
            $"{DatabaseOptions.SectionName}:{nameof(DatabaseOptions.ConnectionString)}",
            Environment.GetEnvironmentVariable(RequiresTestDatabaseFactAttribute.ConnectionStringVariable));
        builder.ConfigureServices(services => services
            .AddAuthentication(HeaderUserTestAuthHandler.SchemeName)
            .AddScheme<AuthenticationSchemeOptions, HeaderUserTestAuthHandler>(
                HeaderUserTestAuthHandler.SchemeName, _ => { }));
    }
}
