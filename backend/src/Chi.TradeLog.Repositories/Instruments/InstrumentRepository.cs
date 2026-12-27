using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Data;
using Dapper;

namespace Chi.TradeLog.Repositories.Instruments;

/// <summary>
/// 以 Dapper 實作的期貨商品規格 Repository。
/// <c>instruments</c> 為全域規格表（所有使用者共用同一份 CME 規格），刻意不含 user_id 過濾。
/// </summary>
public class InstrumentRepository : IInstrumentRepository
{
    private readonly IDbConnectionFactory _connectionFactory;

    // snake_case 欄位以 AS 明確對應到 DataModel 的 PascalCase 屬性。
    private const string SelectAllSql = """
        SELECT
            symbol         AS Symbol,
            name           AS Name,
            point_value    AS PointValue,
            tick_size      AS TickSize,
            round_trip_fee AS RoundTripFee
        FROM instruments
        ORDER BY symbol;
        """;

    /// <summary>
    /// 建立商品規格 Repository。
    /// </summary>
    public InstrumentRepository(IDbConnectionFactory connectionFactory)
    {
        _connectionFactory = connectionFactory;
    }

    /// <summary>
    /// 取得全部商品規格，依代號排序。
    /// </summary>
    public async Task<IReadOnlyList<InstrumentDataModel>> GetAllAsync(CancellationToken cancellationToken = default)
    {
        await using var connection = await _connectionFactory.CreateOpenConnectionAsync(cancellationToken);
        var rows = await connection.QueryAsync<InstrumentDataModel>(new CommandDefinition(
            SelectAllSql, cancellationToken: cancellationToken));
        return rows.AsList();
    }
}
