using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// prop firm 帳戶生命週期欄位（方案大小／階段／狀態／開戶日）與資金帳本
/// <c>account_transactions</c> 資料表。
/// <para>
/// 租戶綁定採「Service 檢查為主、複合外鍵加固」：<c>accounts</c> 加 <c>UNIQUE (user_id, id)</c>，
/// <c>account_transactions</c> 掛 <c>(user_id, account_id) → accounts (user_id, id)</c>，
/// 讓錯綁他人帳戶的金流列在資料庫層被擋下。
/// </para>
/// <para>
/// 刪除規則刻意**不用 RESTRICT**：既有 <c>platforms→accounts</c> 與 <c>users→*</c> 皆為 CASCADE，
/// RESTRICT 會讓合法的連鎖刪除（刪 platform／刪 user）在語句中途撞牆；
/// 改用 <c>NO ACTION DEFERRABLE INITIALLY DEFERRED</c>，同一語句內的連鎖刪除只要在語句結束時
/// 一致即可通過，跨租戶錯綁仍被擋。「不靜默刪金流」的語意由 Service 層前置查詢回 409 保證。
/// </para>
/// </summary>
[Migration(18, "accounts 生命週期欄位與 account_transactions 資金帳本")]
public class Migration0018_AccountLifecycleAndTransactions : Migration
{
    /// <summary>
    /// 擴充 accounts 欄位與唯一鍵，並建立 account_transactions（含複合外鍵、CHECK 與索引）。
    /// </summary>
    public override void Up()
    {
        // 方案大小（50000／100000／150000…）。
        Alter.Table("accounts").AddColumn("plan_size").AsDecimal(18, 2).Nullable();
        // 帳戶階段：Evaluation／Funded。
        Alter.Table("accounts").AddColumn("stage").AsString(32).NotNullable().WithDefaultValue("Evaluation");
        // 帳戶狀態：Active／Passed／Blown／Closed。
        Alter.Table("accounts").AddColumn("status").AsString(32).NotNullable().WithDefaultValue("Active");
        // 開戶日（購買該 prop firm 帳號的日期）。
        Alter.Table("accounts").AddColumn("opened_on").AsDate().Nullable();

        // 複合外鍵的被參照鍵：id 已是全域唯一 PK，加此唯一鍵零資料風險。
        Execute.Sql("ALTER TABLE accounts ADD CONSTRAINT uq_accounts_user_id UNIQUE (user_id, id);");

        Create.Table("account_transactions")
            .WithColumn("id").AsInt64().PrimaryKey().Identity()
            .WithColumn("user_id").AsInt64().NotNullable()
            .WithColumn("account_id").AsString(64).NotNullable()
            // 類型：eval_fee／activation_fee／reset_fee／subscription_fee／payout（DB CHECK 限定）。
            .WithColumn("type").AsString(32).NotNullable()
            // 金額：費用存負值、payout 存正值（符號由 Service 依 type 決定）。
            .WithColumn("amount").AsDecimal(18, 2).NotNullable()
            .WithColumn("occurred_on").AsDate().NotNullable()
            .WithColumn("note").AsCustom("text").Nullable()
            .WithColumn("created_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime)
            .WithColumn("updated_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime);

        // 刪除使用者時串接刪除其所有金流。
        Execute.Sql("""
            ALTER TABLE account_transactions
                ADD CONSTRAINT fk_account_transactions_user
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
            """);

        // 租戶綁定加固：金流的 (user_id, account_id) 必須是同一位使用者名下真實存在的帳戶。
        Execute.Sql("""
            ALTER TABLE account_transactions
                ADD CONSTRAINT fk_account_transactions_account
                FOREIGN KEY (user_id, account_id) REFERENCES accounts (user_id, id)
                ON DELETE NO ACTION DEFERRABLE INITIALLY DEFERRED;
            """);

        // 類型白名單（與 Validator 的 allowlist 對應，資料庫層兜底）。
        Execute.Sql("""
            ALTER TABLE account_transactions
                ADD CONSTRAINT ck_account_transactions_type
                CHECK (type IN ('eval_fee', 'activation_fee', 'reset_fee', 'subscription_fee', 'payout'));
            """);

        // 資金帳本查詢：以使用者＋帳戶為範圍、日期新到舊。
        Execute.Sql("CREATE INDEX ix_account_transactions_user_account_occurred_on ON account_transactions (user_id, account_id, occurred_on DESC);");
    }

    /// <summary>
    /// 移除 account_transactions 與 accounts 的新增欄位／唯一鍵。
    /// </summary>
    public override void Down()
    {
        Delete.Table("account_transactions");

        Execute.Sql("ALTER TABLE accounts DROP CONSTRAINT IF EXISTS uq_accounts_user_id;");

        Delete.Column("opened_on").FromTable("accounts");
        Delete.Column("status").FromTable("accounts");
        Delete.Column("stage").FromTable("accounts");
        Delete.Column("plan_size").FromTable("accounts");
    }
}
