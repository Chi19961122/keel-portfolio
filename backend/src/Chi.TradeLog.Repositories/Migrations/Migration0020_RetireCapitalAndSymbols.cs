using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 移除 initial_capital 與 symbols，商品規格改用 instruments。
/// </summary>
[Migration(20, "移除 initial_capital 與 symbols，商品規格改用 instruments")]
public class Migration0020_RetireCapitalAndSymbols : Migration
{
    /// <summary>
    /// 移除 <c>app_settings.initial_capital</c> 欄位與整張 <c>symbols</c> 表。
    /// </summary>
    public override void Up()
    {
        Delete.Column("initial_capital").FromTable("app_settings");
        Delete.Table("symbols");
    }

    /// <summary>
    /// 還原欄位及資料表結構。
    /// <c>initial_capital</c> 復原為可為 <c>null</c>（無資料可回填，無法安全恢復 NOT NULL）；
    /// <c>symbols</c> 依 Migration 0008 之後的最終結構（複合主鍵 user_id+ticker）重建。
    /// </summary>
    public override void Down()
    {
        Alter.Table("app_settings").AddColumn("initial_capital").AsDecimal(18, 2).Nullable();

        Create.Table("symbols")
            .WithColumn("user_id").AsInt64().NotNullable()
            .WithColumn("ticker").AsString(32).NotNullable();

        Execute.Sql("ALTER TABLE symbols ADD CONSTRAINT pk_symbols PRIMARY KEY (user_id, ticker);");
        Execute.Sql("ALTER TABLE symbols ADD CONSTRAINT fk_symbols_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;");
    }
}
