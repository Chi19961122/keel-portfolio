using System.Globalization;
using System.Text;
using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 建立 <c>instruments</c> 全域商品規格表並植入 16 檔參考主機用的 CME 合約。
/// <para>
/// <c>point_value</c> 語意統一為「價格每移動 1.0 的美元價值」，
/// 損益公式全商品一致：<c>pnl = 價差 × point_value × 口數</c>（外匯不特例）。
/// 本表為**全域共用**（非 user-scoped），是商品規格的唯一權威來源。
/// </para>
/// </summary>
[Migration(17, "建立 instruments 商品規格表並植入 16 檔參考主機用的 CME 合約")]
public class Migration0017_CreateInstruments : Migration
{
    /// <summary>
    /// 商品規格種子：代號、名稱、每 1.0 點的美元價值、最小跳動、每口來回手續費（近似值）。
    /// </summary>
    private static readonly (string Symbol, string Name, decimal PointValue, decimal TickSize, decimal RoundTripFee)[] Seed =
    [
        // 股票指數
        ("MNQ", "Micro E-mini Nasdaq-100", 2m, 0.25m, 1.34m),
        ("NQ", "E-mini Nasdaq-100", 20m, 0.25m, 4.28m),
        ("MES", "Micro E-mini S&P 500", 5m, 0.25m, 1.34m),
        ("ES", "E-mini S&P 500", 50m, 0.25m, 4.28m),
        ("M2K", "Micro E-mini Russell 2000", 5m, 0.1m, 1.34m),
        ("RTY", "E-mini Russell 2000", 50m, 0.1m, 4.28m),
        ("MYM", "Micro E-mini Dow ($0.50)", 0.5m, 1m, 1.34m),
        ("YM", "E-mini Dow ($5)", 5m, 1m, 4.28m),
        // 金屬
        ("MGC", "Micro Gold", 10m, 0.1m, 1.34m),
        ("GC", "Gold", 100m, 0.1m, 4.28m),
        ("SIL", "Micro Silver (1,000 oz)", 1000m, 0.005m, 1.34m),
        ("SI", "Silver (5,000 oz)", 5000m, 0.005m, 4.28m),
        // 能源
        ("MCL", "Micro WTI Crude Oil", 100m, 0.01m, 1.34m),
        ("CL", "Crude Oil (WTI)", 1000m, 0.01m, 4.28m),
        // 外匯（合約規模 €12,500 / €125,000；point_value = 價格每移動 1.0 的美元價值）
        ("M6E", "Micro EUR/USD", 12500m, 0.0001m, 1.34m),
        ("6E", "Euro FX", 125000m, 0.00005m, 4.28m),
    ];

    /// <summary>
    /// 建立資料表並植入 16 檔商品規格。
    /// </summary>
    public override void Up()
    {
        Create.Table("instruments")
            // 商品代號（CME 交易所代號），全域唯一。
            .WithColumn("symbol").AsString(32).PrimaryKey()
            .WithColumn("name").AsString(128).NotNullable()
            // 價格每移動 1.0 的美元價值。
            .WithColumn("point_value").AsDecimal(18, 4).NotNullable()
            // 最小跳動單位（6E 為 0.00005，故保留 8 位小數）。
            .WithColumn("tick_size").AsDecimal(18, 8).NotNullable()
            // 每口來回手續費預設值（交易表單可覆寫）。
            .WithColumn("round_trip_fee").AsDecimal(18, 2).NotNullable()
            .WithColumn("created_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime)
            .WithColumn("updated_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime);

        var sql = new StringBuilder();
        foreach (var (symbol, name, pointValue, tickSize, fee) in Seed)
        {
            sql.Append("INSERT INTO instruments (symbol, name, point_value, tick_size, round_trip_fee) VALUES (");
            sql.Append('\'').Append(symbol).Append("', ");
            sql.Append('\'').Append(name.Replace("'", "''")).Append("', ");
            sql.Append(Num(pointValue)).Append(", ");
            sql.Append(Num(tickSize)).Append(", ");
            sql.Append(Num(fee));
            sql.AppendLine(");");
        }

        Execute.Sql(sql.ToString());
    }

    /// <summary>
    /// 移除資料表。
    /// </summary>
    public override void Down()
    {
        Delete.Table("instruments");
    }

    /// <summary>
    /// 以不受地區設定影響的格式輸出數值字面值。
    /// </summary>
    private static string Num(decimal value) => value.ToString(CultureInfo.InvariantCulture);
}
