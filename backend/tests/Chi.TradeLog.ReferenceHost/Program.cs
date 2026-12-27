using System.Reflection;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Mvc;
using Chi.TradeLog.Api.Authentication;
using Chi.TradeLog.Api.Filters;
using Chi.TradeLog.Api.Mcp;
using Chi.TradeLog.Api.OAuth;
using Chi.TradeLog.Api.Middleware;
using Chi.TradeLog.Api.Validators;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.DependencyInjection;
using Chi.TradeLog.Repositories.Users;
using Chi.TradeLog.Services.ApiTokens;
using Chi.TradeLog.Services.Auth;
using Chi.TradeLog.Services.DependencyInjection;
using Chi.TradeLog.Services.OAuth;
using FluentValidation;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi;
using ModelContextProtocol.AspNetCore;
using ModelContextProtocol.AspNetCore.Authentication;

// 只接受測試腳本建立的本機空資料庫，不能拿任意連線字串執行 migration。
if (args is ["--prepare-tests"])
{
    var connection = new Npgsql.NpgsqlConnectionStringBuilder(Environment.GetEnvironmentVariable("TRADELOG_TEST_DB"));
    if (connection.Host != "127.0.0.1" || connection.Database != "keel_test" || connection.Username != "postgres")
    {
        throw new InvalidOperationException("Expected an ephemeral keel_test database on 127.0.0.1.");
    }

    using (var db = new Npgsql.NpgsqlConnection(connection.ConnectionString))
    {
        db.Open();
        using var command = new Npgsql.NpgsqlCommand(
            "SELECT COUNT(*) FROM pg_tables WHERE schemaname = 'public'", db);
        if (command.ExecuteScalar() is not 0L)
        {
            throw new InvalidOperationException("The integration test database must be empty.");
        }
    }
    var initializer = Host.CreateApplicationBuilder();
    initializer.Services.AddDatabaseInfrastructure(connection.ConnectionString);
    using var host = initializer.Build();
    host.Services.RunDatabaseMigrations();
    return;
}

// 只供 WebApplicationFactory 回歸測試，未包含在網站映像中。
var builder = WebApplication.CreateBuilder(args);
if (!builder.Environment.IsEnvironment("Testing"))
{
    throw new InvalidOperationException("ReferenceHost is an in-process test fixture only.");
}
builder.Configuration["Jwt:Key"] = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48));

const string FrontendCorsPolicy = "frontend";
const string SmartAuthScheme = "Keel";
const string McpPolicy = "Mcp";

// 全域註冊示範帳號寫入封鎖（唯讀展示模式）。刻意做成全域而非逐一在端點加檢查：
// fail-closed，未來新增的寫入端點自動被涵蓋，不需要任何人記得加。
builder.Services.AddControllers(options => options.Filters.Add<DemoAccountWriteFilter>())
    .AddApplicationPart(typeof(DemoAccountWriteFilter).Assembly);
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    options.SwaggerDoc("v1", new OpenApiInfo { Title = "Chi.TradeLog API", Version = "v1" });
    var xmlFile = $"{Assembly.GetExecutingAssembly().GetName().Name}.xml";
    var xmlPath = Path.Combine(AppContext.BaseDirectory, xmlFile);
    if (File.Exists(xmlPath))
    {
        options.IncludeXmlComments(xmlPath);
    }
});

// 反向代理（Fly.io 等）後方以 X-Forwarded-For / X-Forwarded-Proto 還原真實 client IP 與協定；
// 不設定的話 rate limiter 會以 proxy IP 分區，所有使用者共用同一個限流桶。
// 清空 KnownIPNetworks / KnownProxies：Fly 內部 proxy IP 不固定，信任直連的上游 proxy。
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();

    // **安全不變量（勿調高）**：既然上面關掉了已知代理檢查，任何人都能自帶 X-Forwarded-For，
    // 擋住偽造的就只剩這個上限。ForwardLimit = 1 表示只採信 XFF 最右側一筆——那是「直連上游」
    // （正式環境為 Fly 邊緣）自己附加的值，client 塞在左邊的偽造值一律不會被採用。
    //
    // 為什麼重要：rate limiter 以還原後的 RemoteIpAddress 分區（見下方 "auth" policy）。
    // 一旦此值被調高或移除，攻擊者就能每次請求換一個偽造 IP，讓每次登入嘗試各自落在不同的
    // 限流桶，等於完全繞過登入速率限制（暴力破解與帳號列舉的主要防線）。
    //
    // 這行是預設值，明寫出來是為了把「安全取決於它」這件事釘進設定，不再依賴未寫明的預設行為。
    options.ForwardLimit = 1;
});

// 認證行為設定（自助註冊開關等）。
builder.Services.Configure<AuthOptions>(builder.Configuration.GetSection(AuthOptions.SectionName));

// 安全標頭設定（CSP 強制／Report-Only 切換）。
builder.Services.Configure<SecurityHeaderOptions>(
    builder.Configuration.GetSection(SecurityHeaderOptions.SectionName));

// Health check（Fly.io 的 http_service checks 走 /health）。
builder.Services.AddHealthChecks();

// 為靜態資源啟用 Brotli 及 Gzip，減少初次載入的傳輸量。
//
// **刻意只壓靜態 MIME type，不壓 API 回應**：EnableForHttps 預設關閉不是保守，是因為
// BREACH 攻擊——HTTPS 下壓縮一個「同時含機密資料與攻擊者可控輸入」的回應，壓縮率會洩漏
// 機密內容的長度資訊。本專案的 API 回應正好符合那個條件（交易資料 + 使用者可控的標籤／
// 備註／搜尋字串），故 MimeTypes 明確列成 allowlist、**不包含** application/json／
// application/problem+json，而非沿用 ResponseCompressionDefaults.MimeTypes（那份預設清單
// 含 application/json，會誤壓 API 回應）。靜態的 JS/CSS/HTML/SVG 沒有 per-user 機密，壓縮安全，
// 這裡才把 EnableForHttps 打開。
//
// 不含 font/*：woff2 本身已是壓縮格式，再壓沒有效益還多耗 CPU。
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
    options.Providers.Add<BrotliCompressionProvider>();
    options.Providers.Add<GzipCompressionProvider>();
    options.MimeTypes =
    [
        "text/html",
        "text/css",
        "application/javascript",
        "text/javascript",
        "image/svg+xml",
    ];
});

// 允許前端跨來源存取。來源可由設定 Cors:AllowedOrigins 覆寫，預設涵蓋 Vite dev 與容器 nginx。
var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
    ?? ["http://localhost:5173", "http://localhost:8080"];
builder.Services.AddCors(options => options.AddPolicy(FrontendCorsPolicy, policy => policy
    .WithOrigins(allowedOrigins)
    .AllowAnyHeader()
    .AllowAnyMethod()));

// FluentValidation：註冊 Api assembly 內所有 Validator。
builder.Services.AddValidatorsFromAssemblyContaining<TradeQueryParameterValidator>();

// JWT 認證。
var jwtSection = builder.Configuration.GetSection(JwtOptions.SectionName);
builder.Services.Configure<JwtOptions>(jwtSection);
var jwtOptions = jwtSection.Get<JwtOptions>() ?? new JwtOptions();

// MCP OAuth（第二階段，見 docs/plans/2026-12-keel-mcp-oauth.md）：設定 OAuth:Issuer 才啟用。
var oauthSection = builder.Configuration.GetSection(OAuthOptions.SectionName);
builder.Services.Configure<OAuthOptions>(oauthSection);
var oauthOptions = oauthSection.Get<OAuthOptions>() ?? new OAuthOptions();
// 預設驗證依 Bearer 值分流：個人存取金鑰（keel_pat_）交給 ApiToken，OAuth 存取通行證（keel_oat_）交給 OAuthToken，其餘交給 JWT。
// 預設驗證就先認出身分，全域速率限制（UseRateLimiter 在授權之前）才拿得到 sub。
// 金鑰與通行證能用在哪裡由下方授權政策決定：控制器的政策拒絕這兩種身分，只有 /mcp 的政策接受。
builder.Services
    .AddAuthentication(SmartAuthScheme)
    .AddPolicyScheme(SmartAuthScheme, "JWT、個人存取金鑰或 OAuth 通行證", options =>
        options.ForwardDefaultSelector = context =>
        {
            var bearer = ApiTokenAuthenticationHandler.ReadBearer(context.Request);
            if (ApiTokenHelper.LooksLikeToken(bearer))
            {
                return ApiTokenAuthenticationHandler.SchemeName;
            }

            return OAuthTokenHelper.LooksLike(bearer, OAuthTokenHelper.AccessTokenPrefix)
                ? OAuthTokenAuthenticationHandler.SchemeName
                : JwtBearerDefaults.AuthenticationScheme;
        })
    .AddScheme<AuthenticationSchemeOptions, ApiTokenAuthenticationHandler>(ApiTokenAuthenticationHandler.SchemeName, _ => { })
    .AddScheme<AuthenticationSchemeOptions, OAuthTokenAuthenticationHandler>(OAuthTokenAuthenticationHandler.SchemeName, _ => { })
    // MCP SDK 的驗證處理器只負責兩件事：提供 Protected Resource Metadata（RFC 9728），
    // 以及 /mcp 的 401 帶上 WWW-Authenticate: Bearer resource_metadata="…"，讓 Claude 找到登入入口。
    // 認出身分本身轉交預設的分流驗證（ForwardAuthenticate）。
    .AddMcp(options =>
    {
        options.ForwardAuthenticate = SmartAuthScheme;
        if (oauthOptions.IsEnabled)
        {
            options.ResourceMetadata = new()
            {
                Resource = oauthOptions.Resource,
                ResourceName = "Keel",
                AuthorizationServers = [oauthOptions.NormalizedIssuer],
                ScopesSupported = [.. OAuthScopes.All],
            };
        }
    })
    .AddJwtBearer(options =>
    {
        // 保留 JWT 原始 claim 名稱（email/name/sub），不做 inbound 對應。
        options.MapInboundClaims = false;
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwtOptions.Issuer,
            ValidAudience = jwtOptions.Audience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtOptions.Key)),
        };

        // 權杖版本號驗證：簽章通過後，以 sub 查資料庫當前 token_version 與權杖 ver claim 比對。
        // 不符（改密碼／admin 重設／改 email 後版本已 bump）或 ver 缺失 → context.Fail → 401 →
        // 前端既有 unauthorized handler 登出。claim 一律讀原始名稱（MapInboundClaims=false）。
        // 效能：每請求一次單欄查詢；現階段規模可接受，未來可加短 TTL IMemoryCache 降低 DB 壓力。
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = async context =>
            {
                var principal = context.Principal;
                var subClaim = principal?.FindFirst("sub")?.Value;
                var verClaim = principal?.FindFirst("ver")?.Value;

                if (long.TryParse(subClaim, out var userId) is false)
                {
                    context.Fail("權杖識別碼無效。");
                    return;
                }

                var userRepository = context.HttpContext.RequestServices.GetRequiredService<IUserRepository>();
                var currentVersion = await userRepository.GetTokenVersionAsync(userId, context.HttpContext.RequestAborted);

                if (TokenVersionValidator.IsCurrent(verClaim, currentVersion) is false)
                {
                    context.Fail("權杖版本已失效。");
                }
            },
        };
    });
// 授權政策。個人存取金鑰與 OAuth 通行證只限 MCP：預設政策與 Admin 政策都拒絕帶 token_type 的身分
// （登入 JWT 沒有這個 claim），外洩時不能拿去改密碼、管帳號或呼叫其他 REST 端點。
static bool IsApiTokenIdentity(AuthorizationHandlerContext context)
    => context.User.HasClaim(claim => claim.Type == ApiTokenAuthenticationHandler.TokenTypeClaim);
builder.Services.AddAuthorization(options =>
{
    options.DefaultPolicy = new AuthorizationPolicyBuilder()
        .RequireAuthenticatedUser()
        .RequireAssertion(context => IsApiTokenIdentity(context) is false)
        .Build();
    options.AddPolicy("Admin", policy => policy
        .RequireClaim("admin", "true")
        .RequireAssertion(context => IsApiTokenIdentity(context) is false));
    // OAuth 啟用時改由 MCP 驗證處理器發出挑戰（401 帶探索資訊）；未啟用時維持原本的 401。
    options.AddPolicy(McpPolicy, policy => (oauthOptions.IsEnabled
            ? policy.AddAuthenticationSchemes(McpAuthenticationDefaults.AuthenticationScheme)
            : policy)
        .RequireAuthenticatedUser()
        .RequireClaim(
            ApiTokenAuthenticationHandler.TokenTypeClaim,
            ApiTokenAuthenticationHandler.TokenTypeValue,
            OAuthTokenAuthenticationHandler.TokenTypeValue));
});

// 速率限制（Rate limiting）：內建 middleware，per-IP fixed window。
// 只掛匿名 endpoints（login／forgot-password／reset-password），額度從寬（每 IP 每分鐘 10 次），
// 目的是擋自動化腳本（暴力登入、token 猜測）而非擋正常使用者；超額不排隊，直接回 429。
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("auth", httpContext => RateLimitPartition.GetFixedWindowLimiter(
        // 以來源 IP 分區（RemoteIpAddress；反向代理後方需另設 ForwardedHeaders 才會是真實 client IP）。
        partitionKey: httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        factory: _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = 10,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
        }));

    // 已認證使用者的寫入配額（每使用者每分鐘 300 次）。
    //
    // 為什麼是 300：最壞的**合法**節奏是日記自動存檔——前端每 700ms 觸發一次 PUT，
    // 持續打字時可達 85 次/分。300 留了 3.5 倍餘裕，正常使用不可能撞到；
    // 而腳本級濫用會遠超這個數。刻意不分端點訂不同額度：那需要三個沒有真實分佈可依據的
    // 數字，看起來精確但其實是編的，維護面還多三倍。
    //
    // 匯入不受影響：前端一次匯入是**一個**請求（不論幾筆），只佔 1 次額度；
    // 筆數本身由 ImportTradesParameterValidator.MaxImportRows 限制。
    //
    // 只算寫入：讀取不設限（瀏覽、切帳戶、圖表都會打大量 GET）。
    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(httpContext =>
    {
        var method = httpContext.Request.Method;
        if (HttpMethods.IsGet(method) || HttpMethods.IsHead(method) || HttpMethods.IsOptions(method))
        {
            return RateLimitPartition.GetNoLimiter("read");
        }

        // 未認證的寫入（登入、註冊、忘記密碼）由具名的 "auth" policy 以 IP 節流，
        // 這裡不重複計數——否則同一個 IP 的多位使用者會共用桶。
        var userId = httpContext.User.FindFirst("sub")?.Value;
        if (string.IsNullOrEmpty(userId))
        {
            return RateLimitPartition.GetNoLimiter("anonymous");
        }

        return RateLimitPartition.GetFixedWindowLimiter(
            partitionKey: $"user:{userId}",
            factory: _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 300,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                QueueProcessingOrder = QueueProcessingOrder.OldestFirst,
            });
    });

    // 429 必須說得出「你太快了、等一下再試」，而不是讓前端只能顯示「儲存失敗」。
    // 同時帶 Retry-After，讓客戶端知道要等多久。
    options.OnRejected = async (context, cancellationToken) =>
    {
        var retryAfterSeconds = context.Lease.TryGetMetadata(MetadataName.RetryAfter, out var retryAfter)
            ? (int)Math.Ceiling(retryAfter.TotalSeconds)
            : 60;

        context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
        context.HttpContext.Response.Headers.RetryAfter = retryAfterSeconds.ToString();

        await context.HttpContext.Response.WriteAsJsonAsync(
            new ProblemDetails
            {
                Title = "操作過於頻繁",
                Detail = $"短時間內的請求次數過多，請等待約 {retryAfterSeconds} 秒後再試。"
                         + "（若正在編輯，內容不會遺失，稍後重試即可儲存。）",
                Status = StatusCodes.Status429TooManyRequests,
            },
            cancellationToken);
    };
});

// 應用層與資料層。
builder.Services.AddApplicationServices();

// 只有明確指定測試資料庫的 fixture 可以連線，其他測試採用替身。
var connectionString = builder.Configuration["Database:ConnectionString"];
if (string.IsNullOrEmpty(connectionString) || connectionString != Environment.GetEnvironmentVariable("TRADELOG_TEST_DB"))
{
    connectionString = "Host=/nonexistent;Database=test_fixture";
}
else
{
    var settings = new Npgsql.NpgsqlConnectionStringBuilder(connectionString);
    if (settings.Host != "127.0.0.1" || settings.Database != "keel_test")
    {
        throw new InvalidOperationException("Use scripts/test-backend.sh with its isolated database.");
    }
}
builder.Services.AddDatabaseInfrastructure(connectionString);

// MCP OAuth：客戶端身分文件（CIMD）抓取器。具名 HttpClient 不跟隨轉址、只連公開位址、5 秒逾時。
builder.Services.AddMemoryCache();
builder.Services.AddHttpClient(HttpClientIdMetadataFetcher.HttpClientName, client => client.Timeout = TimeSpan.FromSeconds(5))
    .ConfigurePrimaryHttpMessageHandler(HttpClientIdMetadataFetcher.CreateHandler);
builder.Services.AddSingleton<IClientIdMetadataFetcher, HttpClientIdMetadataFetcher>();

// MCP（讓 AI 助理讀寫交易紀錄），Streamable HTTP、無工作階段（Stateless），見 docs/plans/2026-12-keel-mcp.md。
builder.Services.AddMcpServer(options =>
    {
        options.ServerInfo = new() { Name = "Keel", Version = "1.0.0" };
        options.ServerInstructions = "Keel 參考主機提供交易日記。金額單位為美元，日期為 YYYY-MM-DD。"
            + "新增交易前先用 list_accounts 取得帳戶 ID；有券商報表的淨損益時填入 pnl，有合約乘數時不要只用價差自行計算損益。";
    })
    .WithHttpTransport(options => options.SessionMode = HttpServerSessionMode.Stateless)
    .WithTools<KeelTradeTools>()
    .WithTools<KeelJournalTools>();

var app = builder.Build();

// 須在其他 middleware 之前，讓後續管線（rate limiter 等）看到還原後的真實 client IP。
app.UseForwardedHeaders();

// 安全標頭需在例外處理與靜態檔之前掛上，才能涵蓋所有回應（含錯誤頁與 index.html）。
// 須在 UseForwardedHeaders 之後：HSTS 只在 HTTPS 送出，而 IsHttps 要靠還原後的 X-Forwarded-Proto。
app.UseMiddleware<SecurityHeadersMiddleware>();

app.UseMiddleware<ExceptionHandlingMiddleware>();

// /mcp 的 401 補上 scope 參數（MCP SDK 只寫 resource_metadata）；未啟用 OAuth 時不動作。
app.UseMiddleware<McpChallengeScopeMiddleware>();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

// 必須在靜態檔中介軟體之前掛上：UseResponseCompression 是包一層 stream 在回應寫出前攔截，
// 若順序相反，靜態檔案送出時尚未經過壓縮中介軟體。
app.UseResponseCompression();

// 單一部署單位（Fly.io）：backend 兼服前端靜態產物（Dockerfile 把前端 dist 塞進 wwwroot）。
// 本機開發沒有 wwwroot 時 WebRootPath 為 null，自動跳過，不影響既有流程。
var webRootPath = app.Environment.WebRootPath;
var serveSpa = string.IsNullOrEmpty(webRootPath) is false
    && File.Exists(Path.Combine(webRootPath, "index.html"));

// Cache-Control 政策必須與 frontend/nginx.conf 的 map $uri $chi_cache 對齊（兩份要一起改，
// 理由同 SecurityHeadersMiddleware 檔頭註解）：
//   /assets/ 底下是帶內容雜湊的檔名，內容變了檔名就變，可長期快取且標記 immutable；
//   其餘（index.html 與 SPA fallback、無 hash 的 public 檔案如 theme-init.js）用 no-cache——
//   **no-cache 不是「不要快取」，是「可以存但每次都要跟伺服器確認」**，用 no-store
//   會讓每次進站都重下整份 HTML，那是更差的結果。
var staticFileOptions = new StaticFileOptions
{
    OnPrepareResponse = context =>
    {
        var isHashedAsset = context.Context.Request.Path.StartsWithSegments("/assets");
        context.Context.Response.Headers.CacheControl = isHashedAsset
            ? "public, max-age=31536000, immutable"
            : "no-cache";
    },
};

if (serveSpa)
{
    app.UseDefaultFiles();
    app.UseStaticFiles(staticFileOptions);
}

app.UseRouting();

app.UseCors(FrontendCorsPolicy);

app.UseAuthentication();

// 速率限制須在路由之後（依 endpoint 的 [EnableRateLimiting] 判斷）。
//
// **2026-07 起改到認證之後**：per-user 寫入配額要以 JWT 的 sub 分區，而 HttpContext.User
// 要等 UseAuthentication 跑完才有值；擺在認證之前就只能拿到空身分、每個人都會落進同一個桶。
// 匿名端點的 IP 節流（"auth" policy）不受影響——它讀的是 RemoteIpAddress，與身分無關，
// 且無權杖的請求在 UseAuthentication 幾乎不花成本（已有回歸測試守著）。
//
// 擺在授權（UseAuthorization）之前：讓被授權擋下的請求也算進配額，
// 否則攻擊者可以用打不通的請求無限重試而完全不佔額度。
//
// 代價（已知並接受）：帶**有效**權杖的請求會先做一次 token_version 查詢才被節流。
// 若日後成為問題，解法是快取 token_version，而不是把速率限制移回認證之前
// （那會讓 per-user 配額失效）。
app.UseRateLimiter();

app.UseAuthorization();

app.MapControllers();

app.MapHealthChecks("/health");

// MCP 端點只接受個人存取金鑰或 OAuth 存取通行證（McpPolicy）；登入 JWT 不能直接呼叫。
app.MapMcp("/mcp").RequireAuthorization(McpPolicy);

// SPA fallback：非 API 的未知路徑（client-side routing、重新整理）回 index.html。
// 帶同一份 staticFileOptions，讓 fallback 回應也套用同一套 Cache-Control 規則（no-cache）。
if (serveSpa)
{
    app.MapFallbackToFile("index.html", staticFileOptions);
}

app.Run();

/// <summary>
/// 供隔離的整合測試使用，未包含在網站映像中。
/// </summary>
public partial class ReferenceProgram;
