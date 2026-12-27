using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 保留原有 14 位整數，報價小數精度與商品 tick_size 一致。舊損益來源不明，維持原值。
/// </summary>
[Migration(30, "交易價格擴充至八位小數，區分試算及明確帶入的損益")]
public class Migration0030_TradePrecisionAndPnlSource : Migration
{
    /// <summary>
    /// 只擴充欄位，不回填或重算舊交易。
    /// </summary>
    public override void Up()
    {
        Alter.Column("entry_price").OnTable("trades").AsDecimal(22, 8).NotNullable();
        Alter.Column("exit_price").OnTable("trades").AsDecimal(22, 8).NotNullable();
        Alter.Table("trades").AddColumn("pnl_source").AsString(12).Nullable();
    }

    /// <summary>
    /// 有高精度報價或損益來源時禁止降版，避免靜默捨入或遺失來源。
    /// </summary>
    public override void Down()
    {
        Execute.Sql("""
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM trades WHERE pnl_source IS NOT NULL
                    OR entry_price <> round(entry_price, 4) OR exit_price <> round(exit_price, 4)) THEN
                    RAISE EXCEPTION '無法安全降版，交易已有損益來源或高精度報價。';
                END IF;
            END $$;
            """);
        Delete.Column("pnl_source").FromTable("trades");
        Alter.Column("entry_price").OnTable("trades").AsDecimal(18, 4).NotNullable();
        Alter.Column("exit_price").OnTable("trades").AsDecimal(18, 4).NotNullable();
    }
}
