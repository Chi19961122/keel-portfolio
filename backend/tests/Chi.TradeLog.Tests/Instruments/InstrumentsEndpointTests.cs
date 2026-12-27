using System.Net;
using System.Net.Http.Json;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Instruments;
using Chi.TradeLog.Tests.TestAuth;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Xunit;

namespace Chi.TradeLog.Tests.Instruments;

public class InstrumentsEndpointTests :
    IClassFixture<InstrumentsEndpointTests.TestApiFactory>,
    IClassFixture<InstrumentsEndpointTests.AnonymousApiFactory>
{
    private readonly TestApiFactory _factory;
    private readonly AnonymousApiFactory _anonymousFactory;

    public InstrumentsEndpointTests(TestApiFactory factory, AnonymousApiFactory anonymousFactory)
    {
        _factory = factory;
        _anonymousFactory = anonymousFactory;
    }

    [Fact]
    public async Task GetInstruments_ReturnsAllSixteenSpecs()
    {
        var client = _factory.CreateClient();

        var response = await client.GetAsync("/api/instruments");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var instruments = await response.Content.ReadFromJsonAsync<List<InstrumentViewModelResponse>>();
        instruments.Should().NotBeNull();
        instruments!.Should().HaveCount(16);
        var mnq = instruments!.Single(instrument => instrument.Symbol == "MNQ");
        mnq.PointValue.Should().Be(2m);
        mnq.TickSize.Should().Be(0.25m);
        mnq.RoundTripFee.Should().Be(1.34m);
    }

    [Fact]
    public async Task GetInstruments_WithoutToken_Returns401()
    {
        var client = _anonymousFactory.CreateClient();

        var response = await client.GetAsync("/api/instruments");

        // 安全審查第 9 條：商品規格雖為全域資料，仍不開匿名端點。
        response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    /// <summary>
    /// 覆寫 IInstrumentRepository 以脫離真實資料庫；環境設為 Testing 以略過 migration。
    /// </summary>
    public class TestApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IInstrumentRepository>();
                services.AddScoped<IInstrumentRepository, StubInstrumentRepository>();

                services
                    .AddAuthentication(TestAuthHandler.SchemeName)
                    .AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.SchemeName, _ => { });
            });
        }
    }

    /// <summary>
    /// 不覆寫認證方案的 factory：保留正式 JWT Bearer，用來驗證未帶權杖時回 401。
    /// </summary>
    public class AnonymousApiFactory : WebApplicationFactory<ReferenceProgram>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Testing");
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<IInstrumentRepository>();
                services.AddScoped<IInstrumentRepository, StubInstrumentRepository>();
            });
        }
    }

    /// <summary>
    /// 回傳 16 檔 CME 規格（與 Migration 0017 seed 的代號一致）的 Repository 替身。
    /// </summary>
    private class StubInstrumentRepository : IInstrumentRepository
    {
        private static readonly (string Symbol, decimal PointValue, decimal TickSize, decimal Fee)[] Specs =
        [
            ("6E", 125000m, 0.00005m, 4.28m),
            ("CL", 1000m, 0.01m, 4.28m),
            ("ES", 50m, 0.25m, 4.28m),
            ("GC", 100m, 0.1m, 4.28m),
            ("M2K", 5m, 0.1m, 1.34m),
            ("M6E", 12500m, 0.0001m, 1.34m),
            ("MCL", 100m, 0.01m, 1.34m),
            ("MES", 5m, 0.25m, 1.34m),
            ("MGC", 10m, 0.1m, 1.34m),
            ("MNQ", 2m, 0.25m, 1.34m),
            ("MYM", 0.5m, 1m, 1.34m),
            ("NQ", 20m, 0.25m, 4.28m),
            ("RTY", 50m, 0.1m, 4.28m),
            ("SI", 5000m, 0.005m, 4.28m),
            ("SIL", 1000m, 0.005m, 4.28m),
            ("YM", 5m, 1m, 4.28m),
        ];

        public Task<IReadOnlyList<InstrumentDataModel>> GetAllAsync(CancellationToken cancellationToken = default)
        {
            IReadOnlyList<InstrumentDataModel> rows = Specs
                .Select(spec => new InstrumentDataModel
                {
                    Symbol = spec.Symbol,
                    Name = spec.Symbol + " contract",
                    PointValue = spec.PointValue,
                    TickSize = spec.TickSize,
                    RoundTripFee = spec.Fee,
                })
                .ToList();
            return Task.FromResult(rows);
        }
    }

    /// <summary>
    /// 對應 API 的 ViewModel（camelCase JSON）。
    /// </summary>
    private class InstrumentViewModelResponse
    {
        public string Symbol { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public decimal PointValue { get; set; }
        public decimal TickSize { get; set; }
        public decimal RoundTripFee { get; set; }
    }
}
