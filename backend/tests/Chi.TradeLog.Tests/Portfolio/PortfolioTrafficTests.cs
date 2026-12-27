using System.Net;
using Chi.TradeLog.Api.Portfolio;
using FluentAssertions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Primitives;

namespace Chi.TradeLog.Tests.Portfolio;

/// <summary>
/// 以記憶體內的 ASP.NET Core 管線驗證配額，不建立網路連線或呼叫登入服務。
/// </summary>
public class PortfolioTrafficTests
{
    private const string Login = "/api/auth/login";

    [Fact]
    public async Task AssetsApiAndUnknownPaths_ShareClientLimit_ButHealthHasReservedCapacityAsync()
    {
        using var services = CreateServices();
        var pipeline = BuildPipeline(services);
        string[] paths = ["/assets/app.js", "/api/settings", "/unknown"];
        for (var i = 0; i < 180; i++)
        {
            (await SendAsync(pipeline, paths[i % paths.Length])).StatusCode.Should().Be(200);
        }

        (await SendAsync(pipeline, "/assets/app.css")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/health/extra")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/health", method: "POST")).StatusCode.Should().Be(429);
        for (var i = 0; i < 30; i++)
        {
            (await SendAsync(pipeline, "/health")).StatusCode.Should().Be(200);
        }
        (await SendAsync(pipeline, "/health")).StatusCode.Should().Be(429);
    }

    [Fact]
    public async Task GeneralLimit_IsAlsoAppliedAcrossClientsAsync()
    {
        using var services = CreateServices();
        var pipeline = BuildPipeline(services);
        for (var i = 0; i < 600; i++)
        {
            (await SendAsync(pipeline, "/", $"192.0.2.{i % 10 + 1}")).StatusCode.Should().Be(200);
        }

        (await SendAsync(pipeline, "/api/trades", "192.0.2.20")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/health")).StatusCode.Should().Be(200);
    }

    [Fact]
    public async Task StaticFiles_ShareMinuteAndTransferLimitsAcrossAssetsAndRootAsync()
    {
        using var services = CreateServices();
        var pipeline = BuildPipeline(services);
        for (var i = 1; i <= 4; i++)
        {
            var remote = $"192.0.2.{i}";
            for (var j = 0; j < 8; j++)
            {
                (await SendAsync(pipeline, "/assets/chart.js", remote)).StatusCode.Should().Be(200);
                (await SendAsync(pipeline, "/logo.svg", remote)).StatusCode.Should().Be(200);
            }
            (await SendAsync(pipeline, "/assets/chart.js", remote)).StatusCode.Should().Be(429);
            (await SendAsync(pipeline, "/reports", remote)).StatusCode.Should().Be(429);
        }

        (await SendAsync(pipeline, "/logo.svg", "192.0.2.5")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/api/instruments", "192.0.2.5")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/health")).StatusCode.Should().Be(200);
    }

    [Fact]
    public async Task ClientStaticLimit_LeavesApiAvailableWhileTransferBudgetRemainsAsync()
    {
        using var services = CreateServices();
        var pipeline = BuildPipeline(services);
        for (var i = 0; i < 16; i++)
        {
            (await SendAsync(pipeline, "/assets/chart.js")).StatusCode.Should().Be(200);
        }
        (await SendAsync(pipeline, "/logo.svg")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/api/instruments")).StatusCode.Should().Be(200);
        (await SendAsync(pipeline, "/api/trades")).StatusCode.Should().Be(200);
    }

    [Fact]
    public async Task TradeList_HasTighterClientAndGlobalLimitsThanOtherReadsAsync()
    {
        using var services = CreateServices();
        var pipeline = BuildPipeline(services);
        for (var i = 1; i <= 4; i++)
        {
            var remote = $"192.0.2.{i}";
            for (var j = 0; j < 20; j++)
            {
                (await SendAsync(pipeline, "/api/trades", remote)).StatusCode.Should().Be(200);
            }
            (await SendAsync(pipeline, "/API/Trades/", remote)).StatusCode.Should().Be(429);
            (await SendAsync(pipeline, "/api/trades/average-loss", remote)).StatusCode.Should().Be(200);
        }
        (await SendAsync(pipeline, "/api/trades", "192.0.2.5")).StatusCode.Should().Be(429);
    }

    /// <summary>
    /// 先下載 63 MiB，再由八份各 128 KiB 的交易清單用完 64 MiB。
    /// 下載與授權通過的 API 共用傳輸預算，健康檢查仍保留。
    /// </summary>
    [Fact]
    public async Task TradeListAndStaticFiles_ShareLongTermTransferAllowanceAsync()
    {
        using var services = CreateServices();
        var pipeline = BuildPipeline(services);
        for (var i = 0; i < 63; i++)
        {
            (await SendAsync(pipeline, "/logo.svg", $"192.0.2.{1 + i % 4}")).StatusCode.Should().Be(200);
        }

        // 未通過授權的請求應計入次數，但不應扣除交易清單的下載量。
        var denied = BuildPipeline(services, denyBeforeTransfer: true);
        (await SendAsync(denied, "/api/trades")).StatusCode.Should().Be(401);
        for (var i = 0; i < 8; i++)
        {
            (await SendAsync(pipeline, "/api/trades")).StatusCode.Should().Be(200);
        }

        var rejected = await SendAsync(pipeline, "/api/trades/");
        rejected.StatusCode.Should().Be(429);
        rejected.Headers.RetryAfter.ToString().Should().Be("300");
        (await SendAsync(pipeline, "/logo.svg", "192.0.2.5")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/api/settings")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/api/journal/trades")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/health")).StatusCode.Should().Be(200);
    }

    [Fact]
    public async Task FileLargerThanClientAllowance_IsRejectedBeforeConvertingLengthToIntAsync()
    {
        using var services = CreateServices();
        var pipeline = BuildPipeline(services);
        (await SendAsync(pipeline, "/assets/oversized")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/")).StatusCode.Should().Be(200);
    }

    [Fact]
    public async Task LocalLogin_UsesSocketAddress_AndReturnsSmallNonCacheableRejectionAsync()
    {
        using var services = CreateServices();
        var pipeline = BuildPipeline(services);
        for (var i = 0; i < 6; i++)
        {
            var response = await SendAsync(pipeline, Login, flyIp: $"192.0.2.{i}", method: "POST");
            response.StatusCode.Should().Be(200);
        }

        var denied = await SendAsync(pipeline, "/API/Auth/Login/", "::ffff:192.0.2.1", "192.0.2.19", "POST");
        denied.StatusCode.Should().Be(429);
        int.Parse(denied.Headers.RetryAfter.ToString()).Should().BeInRange(1, 60);
        denied.Headers.CacheControl.ToString().Should().Be("no-store");
        denied.Body.Length.Should().BeLessThan(256);
        (await SendAsync(pipeline, Login, "192.0.2.2", method: "POST")).StatusCode.Should().Be(200);
        (await SendAsync(pipeline, "/api/trades")).StatusCode.Should().Be(200);
    }

    [Fact]
    public async Task FlyLogin_OnlyUsesSingleValidFlyAddress_AndGroupsIPv6ByNetworkAsync()
    {
        using var services = CreateServices(onFly: true);
        var pipeline = BuildPipeline(services);
        for (var i = 0; i < 6; i++)
        {
            (await SendAsync(pipeline, Login, flyIp: $"2001:db8::1{i}", method: "POST")).StatusCode.Should().Be(200);
            (await SendAsync(pipeline, Login, flyIp: "invalid", method: "POST")).StatusCode.Should().Be(200);
        }

        (await SendAsync(pipeline, Login, flyIp: "2001:db8::20", method: "POST")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, Login, flyIp: "192.0.2.2, 192.0.2.3", method: "POST")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, Login, flyIp: "192.0.2.2", method: "POST")).StatusCode.Should().Be(200);
    }

    [Fact]
    public async Task Login_HasIndependentGlobalLimitAsync()
    {
        using var services = CreateServices(onFly: true);
        var pipeline = BuildPipeline(services);
        for (var i = 0; i < 24; i++)
        {
            (await SendAsync(pipeline, Login, flyIp: $"192.0.2.{i + 1}", method: "POST")).StatusCode.Should().Be(200);
        }

        (await SendAsync(pipeline, Login, flyIp: "192.0.2.30", method: "POST")).StatusCode.Should().Be(429);
        (await SendAsync(pipeline, "/api/trades")).StatusCode.Should().Be(200);
    }

    [Theory]
    [InlineData("/assets/app.js", "GET", 24)]
    [InlineData("/api/trades", "GET", 4)]
    [InlineData(Login, "POST", 2)]
    [InlineData("/health", "HEAD", 2)]
    public async Task BusyRequests_RejectImmediately_ThenReleaseSlotsAsync(string path, string method, int capacity)
    {
        using var services = CreateServices();
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var pipeline = BuildPipeline(services, _ => release.Task);
        var busy = Enumerable.Range(0, capacity)
            .Select(_ => SendAsync(pipeline, path, method: method)).ToArray();
        try
        {
            var rejected = await SendAsync(pipeline, path, method: method).WaitAsync(TimeSpan.FromSeconds(2));
            rejected.StatusCode.Should().Be(429);
            rejected.Headers.RetryAfter.ToString().Should().Be("1");
        }
        finally
        {
            release.SetResult();
            await Task.WhenAll(busy);
        }

        (await SendAsync(pipeline, path, method: method)).StatusCode.Should().Be(200);
    }

    [Fact]
    public async Task Login_ExceptionsReleaseBothConcurrencySlotsAsync()
    {
        using var services = CreateServices();
        var failed = BuildPipeline(services, _ => throw new InvalidOperationException());
        for (var i = 0; i < 2; i++)
        {
            await Assert.ThrowsAsync<InvalidOperationException>(() => SendAsync(failed, Login, method: "POST"));
        }

        var healthy = BuildPipeline(services);
        (await SendAsync(healthy, Login, method: "POST")).StatusCode.Should().Be(200);
    }

    private static ServiceProvider CreateServices(bool onFly = false)
    {
        var configuration = new ConfigurationManager();
        if (onFly)
        {
            configuration["FLY_APP_NAME"] = "portfolio-test";
            configuration["FLY_MACHINE_ID"] = "local-test";
        }
        return new ServiceCollection()
            .AddSingleton<IConfiguration>(configuration)
            .AddSingleton<IWebHostEnvironment>(new TestEnvironment())
            .AddPortfolioTraffic()
            .BuildServiceProvider();
    }

    private static RequestDelegate BuildPipeline(
        IServiceProvider services, RequestDelegate? endpoint = null, bool denyBeforeTransfer = false)
    {
        var app = new ApplicationBuilder(services);
        app.UsePortfolioTraffic();
        if (denyBeforeTransfer)
        {
            app.Run(context =>
            {
                context.Response.StatusCode = 401;
                return Task.CompletedTask;
            });
        }
        app.UsePortfolioApiDownloads();
        app.Run(endpoint ?? (_ => Task.CompletedTask));
        return app.Build();
    }

    private static async Task<HttpResponse> SendAsync(
        RequestDelegate pipeline, string path, string remote = "192.0.2.1", string? flyIp = null, string method = "GET")
    {
        var context = new DefaultHttpContext();
        context.Request.Path = path;
        context.Request.Method = method;
        context.Connection.RemoteIpAddress = IPAddress.Parse(remote);
        context.Request.Headers["X-Forwarded-For"] = flyIp ?? "192.0.2.99";
        context.Request.Headers["Fly-Client-IP"] = flyIp;
        context.Response.Body = new MemoryStream();
        await pipeline(context);
        return context.Response;
    }

    /// <summary>
    /// 測試只提供檔案長度，不建立檔案或配置等量的記憶體。
    /// </summary>
    private class TestEnvironment : IWebHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Testing";
        public string ApplicationName { get; set; } = "Portfolio";
        public string ContentRootPath { get; set; } = "/";
        public string WebRootPath { get; set; } = "/wwwroot";
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
        public IFileProvider WebRootFileProvider { get; set; } = new TestFiles();
    }

    private class TestFiles : IFileProvider
    {
        public IFileInfo GetFileInfo(string subpath) => subpath.TrimStart('/') switch
        {
            "assets/chart.js" or "logo.svg" => new TestFile { Length = 1024 * 1024 },
            "index.html" => new TestFile { Length = 8192 },
            "assets/oversized" => new TestFile { Length = (long)int.MaxValue + 1 },
            _ => new NotFoundFileInfo(subpath),
        };

        public IDirectoryContents GetDirectoryContents(string subpath) => throw new NotSupportedException();
        public IChangeToken Watch(string filter) => throw new NotSupportedException();
    }

    private class TestFile : IFileInfo
    {
        public bool Exists => true;
        public long Length { get; init; }
        public string? PhysicalPath => null;
        public string Name => "test";
        public DateTimeOffset LastModified => DateTimeOffset.UnixEpoch;
        public bool IsDirectory => false;
        public Stream CreateReadStream() => throw new NotSupportedException();
    }
}
