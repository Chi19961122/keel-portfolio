using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.Instruments;

/// <summary>
/// 以 Dapper 實作的商品規格 Repository。
/// <c>instruments</c> 為全域規格表（公開版與參考主機各自查詢指定目錄），刻意不含 user_id 過濾。
/// </summary>
public class InstrumentRepository : IInstrumentRepository
{
    private readonly IDbConnectionFactory _connectionFactory;
    private readonly bool _portfolio;
    private static readonly string[] FundSymbols = PortfolioFunds.All.Select(fund => fund.Symbol).ToArray();

    // snake_case 欄位以 AS 明確對應到 DataModel 的 PascalCase 屬性。
    private const string SelectAllSql = """
        SELECT
            symbol         AS Symbol,
            name           AS Name,
            point_value    AS PointValue,
            tick_size      AS TickSize,
            round_trip_fee AS RoundTripFee
        FROM instruments
        WHERE (symbol = ANY(@FundSymbols)) = @Portfolio
        ORDER BY symbol;
        """;

    /// <summary>
    /// 建立商品規格 Repository。
    /// </summary>
    public InstrumentRepository(IDbConnectionFactory connectionFactory, bool portfolio = false)
    {
        _connectionFactory = connectionFactory;
        _portfolio = portfolio;
    }

    /// <summary>
    /// 取得全部商品規格，依代號排序。
    /// </summary>
    public async Task<IReadOnlyList<InstrumentDataModel>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var rows = await connection.QueryAsync<InstrumentDataModel>(new CommandDefinition(
            SelectAllSql, new { FundSymbols, Portfolio = _portfolio }, cancellationToken: cancellationToken));
        return rows.AsList();
    }
}
