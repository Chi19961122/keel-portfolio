using System.Data;
using Chi.TradeLog.Repositories.Journal;
using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 建立逐筆交易筆記及舊日記對照表。
/// </summary>
[Migration(29, "建立逐筆交易筆記及舊日記對照表")]
public class Migration0029_CreateTradeJournals : Migration
{
    private const string LogPrefix = "[Migration0029]";

    /// <summary>
    /// 加唯一鍵 → 建兩張表（含外鍵）→ 回填 → 對帳；全部在 migration 的同一個 transaction 內。
    /// </summary>
    public override void Up()
    {
        // 複合外鍵的被參照鍵：id 已是全域唯一 PK，加此唯一鍵零資料風險。
        Execute.Sql("ALTER TABLE trades ADD CONSTRAINT uq_trades_user_id UNIQUE (user_id, id);");

        // 欄位型別與預設值逐一對齊 journal_entries（Migration 0005）。
        Create.Table("trade_journals")
            .WithColumn("trade_id").AsInt64().NotNullable().PrimaryKey("pk_trade_journals")
            .WithColumn("user_id").AsInt64().NotNullable()
            .WithColumn("notes").AsCustom("text").NotNullable().WithDefaultValue("")
            .WithColumn("emotions").AsCustom("text[]").NotNullable().WithDefaultValue("{}")
            .WithColumn("mistakes").AsCustom("jsonb").NotNullable().WithDefaultValue("[]")
            .WithColumn("updated_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime)
            // 回填時承接自哪一列 journal_entries；新寫入的筆記為 NULL。供刪交易時精準清除凍結副本。
            .WithColumn("source_journal_entry_id").AsInt64().Nullable();

        // 刪除使用者時串接刪除其所有交易筆記。
        Execute.Sql("""
            ALTER TABLE trade_journals
                ADD CONSTRAINT fk_trade_journals_user
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
            """);

        // 租戶綁定：筆記的 (user_id, trade_id) 必須是同一位使用者名下真實存在的交易；刪交易即刪筆記。
        Execute.Sql("""
            ALTER TABLE trade_journals
                ADD CONSTRAINT fk_trade_journals_trade
                FOREIGN KEY (user_id, trade_id) REFERENCES trades (user_id, id) ON DELETE CASCADE;
            """);

        // 「全部筆記」清單與刪使用者的 cascade 都以 user_id 檢索。
        Execute.Sql("CREATE INDEX ix_trade_journals_user_id ON trade_journals (user_id);");

        // 欄位同 journal_entries；**明確**建 user_id 外鍵（LIKE／CTAS 不會帶外鍵，刪使用者會殘留筆記與截圖）。
        Create.Table("journal_entries_legacy")
            .WithColumn("id").AsInt64().PrimaryKey("pk_journal_entries_legacy").Identity()
            .WithColumn("user_id").AsInt64().NotNullable()
            .WithColumn("account_id").AsString(64).NotNullable()
            .WithColumn("symbol").AsString(32).NotNullable()
            .WithColumn("entry_date").AsDate().NotNullable()
            .WithColumn("notes").AsCustom("text").NotNullable().WithDefaultValue("")
            .WithColumn("emotions").AsCustom("text[]").NotNullable().WithDefaultValue("{}")
            .WithColumn("mistakes").AsCustom("jsonb").NotNullable().WithDefaultValue("[]")
            .WithColumn("updated_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime)
            // legacy 列只由回填產生，每列都有來源。
            .WithColumn("source_journal_entry_id").AsInt64().NotNullable();

        Execute.Sql("""
            ALTER TABLE journal_entries_legacy
                ADD CONSTRAINT fk_journal_entries_legacy_user
                FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
            """);

        Execute.WithConnection(BackfillAndReconcile);
    }

    /// <summary>
    /// 移除兩張新表與 <c>uq_trades_user_id</c>。**不碰 <c>journal_entries</c>**（它一直完整）。
    /// </summary>
    public override void Down()
    {
        Execute.Sql("DROP TABLE IF EXISTS trade_journals;");
        Execute.Sql("DROP TABLE IF EXISTS journal_entries_legacy;");
        Execute.Sql("ALTER TABLE trades DROP CONSTRAINT IF EXISTS uq_trades_user_id;");
    }

    /// <summary>
    /// 回填全部使用者並對帳；不符即拋例外，讓整個 migration rollback。
    /// </summary>
    private static void BackfillAndReconcile(IDbConnection connection, IDbTransaction transaction)
    {
        var inserted = TradeJournalBackfill.Run(connection, transaction, userIds: null);
        Console.WriteLine($"{LogPrefix} 回填完成：trade_journals＋journal_entries_legacy 共寫入 {inserted} 列。");

        var result = TradeJournalBackfill.Reconcile(connection, transaction, userIds: null);
        if (result.IsClean)
        {
            Console.WriteLine($"{LogPrefix} 對帳通過（按使用者計數、user_id 一致性、內容逐字比對）。");
            return;
        }

        throw new InvalidOperationException(
            $"{LogPrefix} 對帳不符，整個 migration rollback：按使用者不符 {result.PerUserMismatches.Count} 位、" +
            $"user_id 不一致 {result.UserIdMismatchCount} 列、內容不一致 {result.ContentMismatchCount} 列。");
    }
}
