using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 建立 <c>daily_summaries</c> 資料表（每日總結，per-user per-date；不綁帳戶）。
/// 以 <c>(user_id, entry_date)</c> 為複合主鍵。
/// </summary>
[Migration(14, "建立 daily_summaries 資料表")]
public class Migration0014_CreateDailySummaries : Migration
{
    /// <summary>
    /// 建立資料表、複合主鍵與使用者外鍵（刪除使用者時串接刪除其每日總結）。
    /// </summary>
    public override void Up()
    {
        Create.Table("daily_summaries")
            .WithColumn("user_id").AsInt64().NotNullable()
            .WithColumn("entry_date").AsDate().NotNullable()
            .WithColumn("mood").AsCustom("text").Nullable()
            .WithColumn("notes").AsCustom("text").Nullable()
            .WithColumn("updated_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime);

        // 複合主鍵：一位使用者每個日期只有一筆總結。
        Execute.Sql("ALTER TABLE daily_summaries ADD CONSTRAINT pk_daily_summaries PRIMARY KEY (user_id, entry_date);");
        // 刪除使用者時串接刪除其所有每日總結。
        Execute.Sql("ALTER TABLE daily_summaries ADD CONSTRAINT fk_daily_summaries_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;");
    }

    /// <summary>
    /// 移除資料表。
    /// </summary>
    public override void Down()
    {
        Delete.Table("daily_summaries");
    }
}
