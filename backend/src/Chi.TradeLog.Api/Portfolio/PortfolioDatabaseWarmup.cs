using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Data;
using Microsoft.Extensions.Options;
using Npgsql;

namespace Chi.TradeLog.Api.Portfolio;

/// <summary>
/// 使用正式請求的連線工廠，確認公開站的帳號與資料庫權限。
/// </summary>
public interface IPortfolioDatabaseProbe
{
    /// <summary>
    /// 只有連線成功且符合唯讀與示範帳號條件時回傳 true。連線或查詢錯誤交由啟動服務判斷。
    /// </summary>
    Task<bool> CheckAsync(CancellationToken cancellationToken);
}

/// <summary>
/// 由網站實際使用的角色執行一次檢查。Npgsql 會在開啟第一個連線時載入型別資訊，
/// 關閉連線後由同一個連線池供登入及後續查詢使用。
/// </summary>
internal class PortfolioDatabaseProbe : IPortfolioDatabaseProbe
{
    private readonly IDbConnectionFactory _connections;
    private readonly string _demoEmail;

    /// <summary>
    /// 沿用簽發權杖時允許的唯一信箱，設定缺漏時停止啟動。
    /// </summary>
    public PortfolioDatabaseProbe(IDbConnectionFactory connections, IOptions<JwtOptions> options)
    {
        _connections = connections;
        _demoEmail = string.IsNullOrWhiteSpace(options.Value.DemoEmailOnly)
            ? throw new InvalidOperationException("缺少公開站示範帳號設定。")
            : options.Value.DemoEmailOnly;
    }

    /// <summary>
    /// 只讀取檢查結果，不載入帳號內容。確認目前連線的角色、唯讀狀態、查詢時限及有效權限。
    /// </summary>
    public async Task<bool> CheckAsync(CancellationToken cancellationToken)
    {
        const string sql = """
            SELECT current_user = 'keel_reader'
               AND current_database() = 'keel_demo'
               AND current_setting('transaction_read_only') = 'on'
               AND current_setting('default_transaction_read_only') = 'on'
               AND current_setting('statement_timeout')::interval = interval '3 seconds'
               AND NOT has_database_privilege(current_database(), 'CREATE,TEMP')
               AND NOT has_schema_privilege('public', 'CREATE')
               AND NOT EXISTS (
                   SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                   WHERE n.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')
                     AND has_table_privilege(c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER'))
               AND (SELECT count(*) = 1
                       AND count(*) FILTER (WHERE id > 0 AND email = $1 AND is_demo AND NOT is_admin) = 1
                    FROM public.users);
            """;

        await using var connection = await _connections.CreateOpenConnectionAsync(cancellationToken);
        await using var command = new NpgsqlCommand(sql, connection);
        command.Parameters.Add(new NpgsqlParameter<string> { TypedValue = _demoEmail });
        return await command.ExecuteScalarAsync(cancellationToken) is true;
    }
}

/// <summary>
/// 在 HTTP 服務開始監聽前完成資料庫預熱。只重試暫時性錯誤，不延長 SQL 的三秒時限。
/// </summary>
public class PortfolioDatabaseWarmup : IHostedService
{
    private const int MaxAttempts = 4;
    private readonly IPortfolioDatabaseProbe _probe;
    private readonly ILogger<PortfolioDatabaseWarmup> _logger;

    /// <summary>
    /// 建立公開站啟動檢查。
    /// </summary>
    public PortfolioDatabaseWarmup(IPortfolioDatabaseProbe probe, ILogger<PortfolioDatabaseWarmup> logger)
    {
        _probe = probe;
        _logger = logger;
    }

    /// <summary>
    /// 冷啟動時若連線或 PostgreSQL 型別載入逾時，依序等候 250、500、1000 毫秒後重新開啟連線。
    /// </summary>
    public async Task StartAsync(CancellationToken cancellationToken)
    {
        for (var attempt = 1; ; attempt++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            try
            {
                if (await _probe.CheckAsync(cancellationToken) is false)
                {
                    throw new InvalidOperationException("公開站資料庫權限或示範帳號不符，拒絕啟動。");
                }
                _logger.LogInformation("公開站已完成唯讀連線與示範帳號檢查。");
                return;
            }
            catch (Exception ex) when (attempt < MaxAttempts && cancellationToken.IsCancellationRequested is false
                                       && IsTransient(ex))
            {
                var delay = TimeSpan.FromMilliseconds(250 * (1 << (attempt - 1)));
                _logger.LogWarning("公開站資料庫第 {Attempt} 次啟動檢查暫時失敗，將於 {DelayMs} 毫秒後重試。",
                    attempt, delay.TotalMilliseconds);
                await Task.Delay(delay, cancellationToken);
            }
        }
    }

    /// <summary>
    /// PostgreSQL 查詢逾時會回傳 57014，僅在服務本身未被取消時重試。
    /// </summary>
    private static bool IsTransient(Exception exception)
        => exception is TimeoutException or PostgresException { SqlState: PostgresErrorCodes.QueryCanceled }
            or NpgsqlException { IsTransient: true };

    /// <summary>
    /// 啟動檢查不持有連線或背景工作。
    /// </summary>
    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
