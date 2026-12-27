using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 加入預設為關閉的管理員權限。
/// </summary>
[Migration(7, "加入預設為關閉的管理員權限")]
public class Migration0007_AddUserIsAdmin : Migration
{
    /// <summary>
    /// 建立權限欄位。
    /// </summary>
    public override void Up()
    {
        Alter.Table("users")
            .AddColumn("is_admin").AsBoolean().NotNullable().WithDefaultValue(false);
    }

    /// <summary>
    /// 移除欄位。
    /// </summary>
    public override void Down()
    {
        Delete.Column("is_admin").FromTable("users");
    }
}
