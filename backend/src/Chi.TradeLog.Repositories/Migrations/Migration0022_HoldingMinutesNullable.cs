using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 未提供進出場時間時允許 holding_minutes 留空。
/// </summary>
[Migration(22, "未提供進出場時間時允許 holding_minutes 留空")]
public class Migration0022_HoldingMinutesNullable : Migration
{
    /// <summary>
    /// 將 <c>holding_minutes</c> 欄位放寬為可為 <c>null</c>。
    /// </summary>
    public override void Up()
    {
        Alter.Column("holding_minutes").OnTable("trades").AsInt32().Nullable();
    }

    /// <summary>
    /// 結構性復原（不回填資料——放寬前的 <c>null</c> 值無法安全推回一個真實的分鐘數）。
    /// 復原為 NOT NULL 前，既有 <c>null</c> 列先補 0，避免違反約束而讓復原失敗。
    /// </summary>
    public override void Down()
    {
        Execute.Sql("UPDATE trades SET holding_minutes = 0 WHERE holding_minutes IS NULL;");
        Alter.Column("holding_minutes").OnTable("trades").AsInt32().NotNullable();
    }
}
