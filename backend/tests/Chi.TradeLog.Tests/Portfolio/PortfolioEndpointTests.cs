using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Api.Portfolio;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Data;
using Chi.TradeLog.Repositories.Instruments;
using Chi.TradeLog.Repositories.Users;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Controllers;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Primitives;
using Npgsql;

namespace Chi.TradeLog.Tests.Portfolio;

/// <summary>
/// 使用公開版實際入口、路由、驗證、權杖和限流設定。所有 HTTP 請求只進入記憶體內的 TestServer。
/// </summary>
public class PortfolioEndpointTests : IClassFixture<PortfolioEndpointTests.PortfolioFactory>
{
    private const string DemoEmail = "demo@keel.example";
    private const string Login = "/api/auth/login";
    private const string Refresh = "/api/auth/refresh";
    private readonly PortfolioFactory _factory;

    public PortfolioEndpointTests(PortfolioFactory factory)
    {
        _factory = factory;
    }

    /// <summary>
    /// 即使前端檔案和 HTTP 路由都已配置，唯讀條件不符也不可啟動公開主機。
    /// </summary>
    [Fact]
    public void InvalidDatabaseIdentity_PreventsStartingHealthEndpoint()
    {
        using var host = _factory.WithWebHostBuilder(builder => builder.ConfigureServices(services =>
            services.RemoveAll<IPortfolioDatabaseProbe>()
                .AddSingleton<IPortfolioDatabaseProbe>(new TestReadiness(false))));
        Action start = () =>
        {
            using var client = host.CreateClient();
        };
        start.Should().Throw<InvalidOperationException>().WithMessage("*拒絕啟動*");
    }

    /// <summary>
    /// 枚舉實際發布的路由與方法，即使外層中介軟體擋下寫入，也要確認 MVC 沒有註冊該路由。
    /// </summary>
    [Fact]
    public void PublishedControllers_ExposeOnlyTwelveActions_OnlyLoginAllowsAnonymous()
    {
        var endpoints = _factory.Services.GetRequiredService<EndpointDataSource>().Endpoints
            .OfType<RouteEndpoint>()
            .Where(endpoint => endpoint.Metadata.GetMetadata<ControllerActionDescriptor>() is not null)
            .Select(endpoint => new
            {
                Route = endpoint.Metadata.GetRequiredMetadata<IHttpMethodMetadata>().HttpMethods.Single()
                    + " /" + endpoint.RoutePattern.RawText!.TrimStart('/').ToLowerInvariant(),
                Anonymous = endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null,
            }).ToArray();

        endpoints.Select(endpoint => endpoint.Route).Should().BeEquivalentTo(
            "POST /api/auth/login", "POST /api/auth/refresh",
            "GET /api/settings", "GET /api/instruments", "GET /api/trades", "GET /api/trades/average-loss",
            "GET /api/journal/trades", "GET /api/journal/trades/{tradeid:long}",
            "GET /api/journal/daily", "GET /api/journal/daily/{date}",
            "GET /api/journal/text/trades", "GET /api/journal/text/daily");
        endpoints.Where(endpoint => endpoint.Anonymous).Select(endpoint => endpoint.Route)
            .Should().Equal("POST /api/auth/login");
    }

    [Theory]
    [InlineData("GET", "/api/settings")]
    [InlineData("GET", "/api/instruments")]
    [InlineData("GET", "/api/trades?accountIds=demo-atlas&accountIds=demo-orbit")]
    [InlineData("GET", "/api/trades/average-loss")]
    [InlineData("GET", "/api/journal/trades")]
    [InlineData("GET", "/api/journal/trades/1")]
    [InlineData("GET", "/api/journal/daily")]
    [InlineData("GET", "/api/journal/daily/2026-12-01")]
    [InlineData("GET", "/api/journal/text/trades?accountIds=demo-orbit")]
    [InlineData("GET", "/api/journal/text/daily")]
    [InlineData("POST", Refresh)]
    public async Task AnonymousRequests_RequireBearerForAllOtherActionsAsync(string method, string path)
    {
        using var client = _factory.NewClient();
        using var request = new HttpRequestMessage(new HttpMethod(method), path);
        using var response = await client.SendAsync(request);
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        response.Headers.WwwAuthenticate.Should().Contain(header => header.Scheme == "Bearer");
        response.Headers.CacheControl?.NoStore.Should().BeTrue();
    }

    [Theory]
    [InlineData("POST", "/api/auth/register")]
    [InlineData("POST", "/api/auth/forgot-password")]
    [InlineData("POST", "/api/auth/reset-password")]
    [InlineData("PUT", "/api/auth/profile")]
    [InlineData("POST", "/api/trades/import")]
    [InlineData("POST", "/api/trades")]
    [InlineData("PUT", "/api/journal/daily/2026-12-01")]
    [InlineData("DELETE", "/api/trades/1")]
    [InlineData("POST", "/api/users")]
    [InlineData("POST", "/api/settings/api-tokens")]
    [InlineData("POST", "/oauth/token")]
    [InlineData("POST", "/mcp")]
    public async Task NonDemoMutations_AreRejectedBeforeModelBindingAsync(string method, string path)
    {
        using var client = _factory.NewClient();
        using var request = new HttpRequestMessage(new HttpMethod(method), path);
        using var response = await client.SendAsync(request);
        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Theory]
    [InlineData("/api/users")]
    [InlineData("/api/export")]
    [InlineData("/api/settings/api-tokens")]
    [InlineData("/api/settings/oauth-grants")]
    [InlineData("/api/oauth/authorize")]
    [InlineData("/.well-known/oauth-authorization-server")]
    [InlineData("/mcp")]
    [InlineData("/swagger/index.html")]
    [InlineData("/swagger/v1/swagger.json")]
    [InlineData("/api/unknown")]
    [InlineData("/unknown")]
    [InlineData("/reports/unknown")]
    public async Task DisabledOrUnknownRoutes_DoNotServeTheSpaAsync(string path)
    {
        using var client = _factory.NewClient();
        using var response = await client.GetAsync(path);
        response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        (await response.Content.ReadAsStringAsync()).Should().BeEmpty();
    }

    [Theory]
    [InlineData("/api/trades?accountIds=other")]
    [InlineData("/api/trades?accountIds=demo-atlas&accountIds=other")]
    [InlineData("/api/trades?accountIds=demo-atlas&accountIds=demo-orbit&accountIds=demo-atlas")]
    [InlineData("/api/journal/text/trades?accountIds=other")]
    [InlineData("/api/trades?accountIds=demo-orbit&userId=42")]
    [InlineData("/api/settings?accountIds=demo-atlas")]
    [InlineData("/api/journal/daily/2026-02-29")]
    public async Task InvalidQueriesAndDates_AreRejectedBeforeAuthenticationAsync(string path)
    {
        using var client = _factory.NewClient();
        using var response = await client.GetAsync(path);
        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Theory]
    [InlineData(Login, "cross-site")]
    [InlineData(Refresh, "same-site")]
    public async Task BrowserSessions_RejectRequestsFromOtherOriginsAsync(string path, string site)
    {
        using var client = _factory.NewClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(new { }) };
        request.Headers.Add("Sec-Fetch-Site", site);
        using var response = await client.SendAsync(request);
        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        response.Headers.Contains("Access-Control-Allow-Origin").Should().BeFalse();
    }

    [Theory]
    [InlineData(Login, "https://other.test")]
    [InlineData(Refresh, "http://portfolio.test")]
    [InlineData(Refresh, "https://portfolio.test:8443")]
    [InlineData(Refresh, "null")]
    public async Task SessionOrigin_MustMatchSchemeHostAndPortAsync(string path, string origin)
    {
        using var client = _factory.NewClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(new { }) };
        request.Headers.Add("Origin", origin);
        using var response = await client.SendAsync(request);
        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Login_RejectsOversizedAndUnsupportedBodiesAsync()
    {
        using var client = _factory.NewClient();
        using var oversized = await client.PostAsync(Login, new StringContent(new string(' ', 1025), Encoding.UTF8, "application/json"));
        oversized.StatusCode.Should().Be(HttpStatusCode.RequestEntityTooLarge);
        using var text = await client.PostAsync(Login, new StringContent("{}"));
        text.StatusCode.Should().Be(HttpStatusCode.UnsupportedMediaType);
    }

    /// <summary>
    /// 確認首頁確實存在，避免測試因沒有 wwwroot 而誤認未知路徑正確回傳 404。
    /// </summary>
    [Fact]
    public async Task HealthAndExplicitSpaRoutes_AreAvailableAnonymouslyAsync()
    {
        using var client = _factory.NewClient();
        using var health = await client.GetAsync("/health");
        health.StatusCode.Should().Be(HttpStatusCode.OK);
        (await health.Content.ReadAsStringAsync()).Should().Be("ok");

        foreach (var path in new[] { "/", "/trades", "/calendar", "/journal", "/reports", "/settings", "/day/2026-12-01" })
        {
            using var response = await client.GetAsync(path);
            response.StatusCode.Should().Be(HttpStatusCode.OK, path);
            (await response.Content.ReadAsStringAsync()).Should().Be(IndexFile.Html);
            response.Headers.Contains("Content-Security-Policy").Should().BeTrue();
        }
    }

    /// <summary>
    /// 以暫時產生的測試密碼跑完整登入與換發流程。另建主機以免登入次數受到其他案例影響。
    /// </summary>
    [Fact]
    public async Task OnlyDemoIdentity_CanSignInReadAndRefresh_ButCannotWriteAsync()
    {
        await using var host = new PortfolioFactory();
        using var client = host.NewClient();
        var password = host.Password;
        using var other = await client.PostAsJsonAsync(Login, new { email = "other@keel.example", password });
        other.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        client.DefaultRequestHeaders.Add("Origin", "https://portfolio.test");
        client.DefaultRequestHeaders.Add("Sec-Fetch-Site", "same-origin");
        using var login = await client.PostAsJsonAsync(Login, new { email = DemoEmail, password, remember = true });
        login.StatusCode.Should().Be(HttpStatusCode.OK);
        login.Headers.CacheControl?.NoStore.Should().BeTrue();
        var session = await login.Content.ReadFromJsonAsync<AuthViewModel>();
        var token = new JwtSecurityTokenHandler().ReadJwtToken(session!.Token);
        token.Claims.Should().Contain(claim => claim.Type == "demo" && claim.Value == "true");
        token.Claims.Should().Contain(claim => claim.Type == "admin" && claim.Value == "false");
        token.Claims.Should().Contain(claim => claim.Type == "rem" && claim.Value == "false");
        token.ValidTo.Should().BeCloseTo(DateTime.UtcNow.AddMinutes(30), TimeSpan.FromMinutes(1));
        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", session.Token);
        using var read = await client.GetAsync("/api/instruments");
        read.StatusCode.Should().Be(HttpStatusCode.OK);
        using var write = await client.PostAsJsonAsync("/api/trades/import", new { });
        write.StatusCode.Should().Be(HttpStatusCode.Forbidden);
        using var refresh = await client.PostAsync(Refresh, null);
        refresh.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    /// <summary>
    /// 僅替換資料來源和前端檔案，不覆寫驗證或授權政策。
    /// </summary>
    public class PortfolioFactory : WebApplicationFactory<PortfolioProgram>
    {
        public string Password { get; } = Guid.NewGuid().ToString("N");

        public HttpClient NewClient() => CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://portfolio.test"), AllowAutoRedirect = false, HandleCookies = false,
        });

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Production");
            builder.ConfigureServices((context, services) =>
            {
                context.HostingEnvironment.WebRootFileProvider = new IndexFile();
                services.RemoveAll<IDbConnectionFactory>().AddSingleton<IDbConnectionFactory, NoDatabase>();
                services.RemoveAll<IPortfolioDatabaseProbe>()
                    .AddSingleton<IPortfolioDatabaseProbe>(new TestReadiness(true));
                services.RemoveAll<IUserRepository>().AddSingleton<IUserRepository>(new TestUsers(Password));
                services.RemoveAll<IInstrumentRepository>().AddSingleton<IInstrumentRepository, StubInstrumentRepository>();
            });
        }
    }

    private class TestReadiness : IPortfolioDatabaseProbe
    {
        private readonly bool _ready;

        public TestReadiness(bool ready) => _ready = ready;

        public Task<bool> CheckAsync(CancellationToken cancellationToken) => Task.FromResult(_ready);
    }

    private class NoDatabase : IDbConnectionFactory
    {
        public Task<NpgsqlConnection> CreateOpenConnectionAsync(CancellationToken cancellationToken = default)
            => throw new InvalidOperationException("本測試不得開啟資料庫連線。");
    }

    /// <summary>
    /// 兩個測試身分都有正確密碼和示範旗標，只有公開版指定的信箱應取得權杖。
    /// </summary>
    private class TestUsers : IUserRepository
    {
        private readonly string _hash;
        public TestUsers(string password) => _hash = BCrypt.Net.BCrypt.HashPassword(password, 4);

        public Task<UserDataModel?> GetByEmailAsync(string email, CancellationToken cancellationToken = default)
            => Task.FromResult<UserDataModel?>(new UserDataModel
            {
                Id = 1, Email = email, IsDemo = true, DisplayName = "Demo", PasswordHash = _hash,
            });

        public Task<UserDataModel?> GetByIdAsync(long id, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyList<UserDataModel>> GetAllAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<bool> ExistsByEmailAsync(string email, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<long> InsertAsync(UserDataModel user, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<int> UpdatePasswordAsync(long id, string hash, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<int> UpdateProfileAsync(long id, string email, string name, bool admin, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<int> DeleteAsync(long id, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<int> CountAdminsAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<int?> GetTokenVersionAsync(long id, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<int> BumpTokenVersionAsync(long id, CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }

    /// <summary>
    /// 只提供首頁，方便驗證允許的前端路由與未知路徑。
    /// </summary>
    private class IndexFile : IFileProvider, IFileInfo
    {
        public const string Html = "<!doctype html><title>Test SPA</title>";
        public IFileInfo GetFileInfo(string subpath) => subpath.TrimStart('/') == "index.html" ? this : new NotFoundFileInfo(subpath);
        public IDirectoryContents GetDirectoryContents(string subpath) => NotFoundDirectoryContents.Singleton;
        public IChangeToken Watch(string filter) => NullChangeToken.Singleton;
        public bool Exists => true;
        public long Length => Html.Length;
        public string? PhysicalPath => null;
        public string Name => "index.html";
        public DateTimeOffset LastModified => DateTimeOffset.UnixEpoch;
        public bool IsDirectory => false;
        public Stream CreateReadStream() => new MemoryStream(Encoding.ASCII.GetBytes(Html));
    }
}
