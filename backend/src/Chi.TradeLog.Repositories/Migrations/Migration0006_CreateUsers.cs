using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 建立 users 資料表並標記作品集資料庫。
/// </summary>
[Migration(6, "建立 users 資料表並標記作品集資料庫")]
public class Migration0006_CreateUsers : Migration
{
    /// <summary>
    /// 建立空白使用者資料表，讓示範資料遷移能驗證來源。
    /// </summary>
    public override void Up()
    {
        Create.Table("users")
            .WithColumn("id").AsInt64().PrimaryKey().Identity()
            .WithColumn("email").AsString(256).NotNullable().Unique()
            .WithColumn("password_hash").AsString(256).NotNullable()
            .WithColumn("display_name").AsString(128).NotNullable()
            .WithColumn("created_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime);

        Execute.Sql("COMMENT ON TABLE users IS 'keel-portfolio-v1';");
    }

    /// <summary>
    /// 移除資料表。
    /// </summary>
    public override void Down()
    {
        Delete.Table("users");
    }
}
