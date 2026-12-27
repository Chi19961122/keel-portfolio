using System.Security.Cryptography;
using System.Text;
using Chi.TradeLog.Api.Filters;
using Chi.TradeLog.Api.Middleware;
using Chi.TradeLog.Api.Portfolio;
using Chi.TradeLog.Api.Validators;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.DependencyInjection;
using Chi.TradeLog.Services.DependencyInjection;
using Chi.TradeLog.Services.OAuth;
using FluentValidation;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.IdentityModel.Tokens;

// 公開版只有一種部署。網站永遠透過容器內的 Unix socket 連到專用唯讀角色。
// 連線目的地不接受環境變數或使用者輸入。建庫只由初始化程序以另一個 OS 身分呼叫。
const string Database = "Host=/run/keel;Database=keel_demo;Timeout=3;Command Timeout=4;Maximum Pool Size=6;";
if (args is ["--seed-portfolio"])
{
    var initializer = Host.CreateApplicationBuilder();
    initializer.Services.AddDatabaseInfrastructure(Database + "Username=postgres", portfolio: true);
    using var host = initializer.Build();
    host.Services.RunDatabaseMigrations();
    return;
}

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
    options.Limits.MaxConcurrentConnections = 64;
    options.Limits.MaxRequestBodySize = PortfolioRequests.MaxBodyBytes;
    options.Limits.MaxRequestLineSize = 2048;
    options.Limits.MaxRequestHeadersTotalSize = 16384;
    options.Limits.MaxRequestHeaderCount = 48;
    options.Limits.RequestHeadersTimeout = TimeSpan.FromSeconds(8);
    options.Limits.KeepAliveTimeout = TimeSpan.FromSeconds(20);
});

builder.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
builder.Services.AddPortfolioTraffic();
builder.Services.AddControllers(options =>
{
    options.Conventions.Add(new PortfolioActions());
    options.Filters.Add<DemoAccountWriteFilter>();
    options.MaxModelBindingCollectionSize = 16;
}).AddJsonOptions(options =>
{
    options.JsonSerializerOptions.MaxDepth = 8;
    options.JsonSerializerOptions.UnmappedMemberHandling = System.Text.Json.Serialization.JsonUnmappedMemberHandling.Disallow;
});
builder.Services.AddValidatorsFromAssemblyContaining<TradeQueryParameterValidator>();
builder.Services.AddApplicationServices();
builder.Services.RemoveAll<IOAuthService>();
builder.Services.AddDatabaseInfrastructure(Database + "Username=keel_reader", portfolio: true);
// 啟動服務先經由實際連線池完成唯讀檢查，再由 Kestrel 開始接受請求（含 /health）。
builder.Services.AddSingleton<IPortfolioDatabaseProbe, PortfolioDatabaseProbe>();
builder.Services.AddHostedService<PortfolioDatabaseWarmup>();
builder.Services.Configure<AuthOptions>(options => options.RegistrationEnabled = false);

// 金鑰只活在本次程序記憶體。冷啟動重新建立資料與金鑰，舊工作階段須重新登入。
const string Issuer = "Keel.Portfolio";
const string DemoEmail = "demo@keel.example";
var signingKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(48));
builder.Services.Configure<JwtOptions>(options =>
{
    options.Key = signingKey;
    options.Issuer = Issuer;
    options.Audience = Issuer;
    options.ExpiryMinutes = options.RememberExpiryMinutes = 30;
    options.DemoEmailOnly = DemoEmail;
});
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer(options =>
{
    options.MapInboundClaims = false;
    options.IncludeErrorDetails = false;
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidIssuer = Issuer,
        ValidateAudience = true,
        ValidAudience = Issuer,
        ValidateLifetime = true,
        ClockSkew = TimeSpan.FromSeconds(10),
        ValidateIssuerSigningKey = true,
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)),
        ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
    };
});
builder.Services.AddAuthorization(options =>
{
    // 專用資料庫每次只產生一個不可變的展示身分，沒有可修改密碼或角色的介面。
    options.DefaultPolicy = options.FallbackPolicy = new AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser()
        .RequireClaim("email", DemoEmail)
        .RequireClaim("demo", "true")
        .RequireClaim("admin", "false")
        .RequireAssertion(context => long.TryParse(context.User.FindFirst("sub")?.Value, out var id) && id > 0)
        .Build();
});
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
    options.MimeTypes = ["text/html", "text/css", "application/javascript", "text/javascript", "image/svg+xml"];
});

var app = builder.Build();
app.UseMiddleware<SecurityHeadersMiddleware>();
app.UsePortfolioTraffic();
app.UseMiddleware<ExceptionHandlingMiddleware>();
app.Use(PortfolioRequests.CheckAsync);
app.UseResponseCompression();

var staticFiles = new StaticFileOptions
{
    OnPrepareResponse = context =>
    {
        context.Context.Response.Headers.CacheControl = context.Context.Request.Path.StartsWithSegments("/assets")
            ? "public, max-age=31536000, immutable" : "no-cache";
    },
};
var serveSpa = app.Environment.WebRootFileProvider.GetFileInfo("index.html").Exists;
if (serveSpa)
{
    app.UseStaticFiles(staticFiles);
}

app.UseRouting();
app.Use(async (context, next) =>
{
    // 未開放的路徑不做驗證、查詢或 SPA fallback。
    if (context.GetEndpoint() is null)
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }
    await next(context);
});
app.UseAuthentication();
app.UseAuthorization();
app.UsePortfolioApiDownloads();
app.MapControllers();
app.MapGet("/health", () => Results.Text("ok")).AllowAnonymous();
if (serveSpa)
{
    foreach (var route in new[] { "/", "/trades", "/calendar", "/journal", "/reports", "/settings", "/day/{date}" })
    {
        app.MapFallbackToFile(route, "index.html", staticFiles).AllowAnonymous();
    }
}

app.Run();

/// <summary>
/// 專供公開站整合測試定位實際網站入口。
/// </summary>
public partial class PortfolioProgram;
