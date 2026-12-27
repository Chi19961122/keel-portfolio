using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 移除 trades.r_multiple，改由歷史平均虧損計算。
/// </summary>
[Migration(26, "移除 trades.r_multiple，改由歷史平均虧損計算")]
public class Migration0026_DropTradeRMultiple : Migration
{
    /// <summary>
    /// 移除 <c>r_multiple</c> 欄位。
    /// </summary>
    public override void Up()
    {
        Delete.Column("r_multiple").FromTable("trades");
    }

    /// <summary>
    /// 結構性復原：重建欄位並回填 <c>0</c>。
    /// </summary>
    public override void Down()
    {
        Alter.Table("trades")
            .AddColumn("r_multiple").AsDecimal(10, 2).NotNullable().SetExistingRowsTo(0);
    }
}
