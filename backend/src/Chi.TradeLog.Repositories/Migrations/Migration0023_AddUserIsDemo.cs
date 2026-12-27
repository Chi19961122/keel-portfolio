using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 加入唯讀展示身分欄位。
/// </summary>
[Migration(23, "加入唯讀展示身分欄位")]
public class Migration0023_AddUserIsDemo : Migration
{
    /// <summary>
    /// 新增 is_demo 欄位，一般帳戶預設為 false。
    /// </summary>
    public override void Up()
    {
        Alter.Table("users")
            .AddColumn("is_demo").AsBoolean().NotNullable().WithDefaultValue(false);
    }

    /// <summary>
    /// 移除欄位。
    /// </summary>
    public override void Down()
    {
        Delete.Column("is_demo").FromTable("users");
    }
}
