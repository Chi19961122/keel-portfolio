using Chi.TradeLog.Api.Portfolio;
using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;

namespace Chi.TradeLog.Tests.Portfolio;

/// <summary>
/// 在記憶體內模擬 PostgreSQL 冷啟動與設定錯誤，確認重試有上限且可取消。
/// </summary>
public class PortfolioDatabaseWarmupTests
{
    [Fact]
    public async Task QueryTimeout_RetriesAndRequiresSuccessfulReadOnlyCheckAsync()
    {
        var probe = new ScriptedProbe(attempt => attempt == 1
            ? throw new PostgresException("timeout", "ERROR", "ERROR", "57014")
            : true);

        await Warmup(probe).StartAsync(CancellationToken.None);
        probe.Attempts.Should().Be(2);
    }

    [Fact]
    public async Task PersistentTimeout_StopsAfterFourthAttemptAsync()
    {
        var probe = new ScriptedProbe(_ => throw new TimeoutException());
        await Assert.ThrowsAsync<TimeoutException>(() => Warmup(probe).StartAsync(CancellationToken.None));
        probe.Attempts.Should().Be(4);
    }

    [Fact]
    public async Task PermissionDenied_DoesNotRetryAsync()
    {
        var probe = new ScriptedProbe(_ => throw new PostgresException("permission denied", "ERROR", "ERROR", "42501"));
        await Assert.ThrowsAsync<PostgresException>(() => Warmup(probe).StartAsync(CancellationToken.None));
        probe.Attempts.Should().Be(1);
    }

    [Fact]
    public async Task IncorrectDatabaseOrDemoRole_DoesNotRetryAsync()
    {
        var probe = new ScriptedProbe(_ => false);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Warmup(probe).StartAsync(CancellationToken.None));
        probe.Attempts.Should().Be(1);
    }

    [Fact]
    public async Task CancellationDuringBackoff_DoesNotReconnectAsync()
    {
        using var stopped = new CancellationTokenSource();
        var probe = new ScriptedProbe(_ => throw new TimeoutException());
        var start = Warmup(probe).StartAsync(stopped.Token);
        stopped.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => start);
        probe.Attempts.Should().Be(1);
    }

    private static PortfolioDatabaseWarmup Warmup(IPortfolioDatabaseProbe probe)
        => new(probe, NullLogger<PortfolioDatabaseWarmup>.Instance);

    private class ScriptedProbe : IPortfolioDatabaseProbe
    {
        private readonly Func<int, bool> _check;

        public ScriptedProbe(Func<int, bool> check) => _check = check;

        public int Attempts { get; private set; }

        public Task<bool> CheckAsync(CancellationToken cancellationToken)
            => Task.FromResult(_check(++Attempts));
    }
}
