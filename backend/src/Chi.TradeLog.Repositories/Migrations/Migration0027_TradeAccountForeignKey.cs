using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 以複合外鍵限制交易只能引用同使用者的帳戶。
/// </summary>
[Migration(27, "以複合外鍵限制交易只能引用同使用者的帳戶")]
public class Migration0027_TradeAccountForeignKey : Migration
{
    /// <summary>
    /// 延後檢查外鍵，允許同一交易內連鎖移除使用者及其所有資料。
    /// </summary>
    public override void Up()
    {
        Execute.Sql("""
            ALTER TABLE trades
                ADD CONSTRAINT fk_trades_account
                FOREIGN KEY (user_id, account_id) REFERENCES accounts (user_id, id)
                ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
            """);
    }

    /// <summary>
    /// 移除複合外鍵。
    /// </summary>
    public override void Down()
    {
        Execute.Sql("ALTER TABLE trades DROP CONSTRAINT IF EXISTS fk_trades_account;");
    }
}
