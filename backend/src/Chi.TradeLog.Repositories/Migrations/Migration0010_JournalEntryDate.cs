using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 交易日記改用完整日期：`day`（當月第幾天）→ `entry_date`（date），
/// 避免跨月時不同月份的同日日記互相覆蓋（完整日期模型遷移的一環）。
/// </summary>
[Migration(10, "journal_entries 改用完整日期 entry_date")]
public class Migration0010_JournalEntryDate : Migration
{
    /// <summary>
    /// 以完整日期取代 day 欄位並更新唯一鍵。
    /// </summary>
    public override void Up()
    {
        Alter.Table("journal_entries").AddColumn("entry_date").AsDate().NotNullable();
        Execute.Sql("""
            ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS uq_journal_entry;
            ALTER TABLE journal_entries ADD CONSTRAINT uq_journal_entry UNIQUE (user_id, account_id, symbol, entry_date);
            """);
        Delete.Column("day").FromTable("journal_entries");
    }

    /// <summary>
    /// 還原為 day（僅取日的部分，跨月資訊會遺失）。
    /// </summary>
    public override void Down()
    {
        Alter.Table("journal_entries").AddColumn("day").AsInt32().Nullable();
        Execute.Sql("UPDATE journal_entries SET day = EXTRACT(DAY FROM entry_date)::int;");
        Execute.Sql("ALTER TABLE journal_entries ALTER COLUMN day SET NOT NULL;");
        Execute.Sql("""
            ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS uq_journal_entry;
            ALTER TABLE journal_entries ADD CONSTRAINT uq_journal_entry UNIQUE (user_id, account_id, symbol, day);
            """);
        Delete.Column("entry_date").FromTable("journal_entries");
    }
}
