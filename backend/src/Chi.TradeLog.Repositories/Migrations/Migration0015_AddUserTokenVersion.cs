using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 為 <c>users</c> 加上 <c>token_version</c> 欄位（權杖版本號）。
/// 改密碼／admin 重設／改 email 後 bump 此值，使既有 JWT 立即失效。
/// 相容擴充：NOT NULL DEFAULT 0，既有使用者回填為 0，舊 client 不受影響。
/// </summary>
[Migration(15, "users 加入 token_version（權杖版本號）")]
public class Migration0015_AddUserTokenVersion : Migration
{
    /// <summary>
    /// 新增 <c>token_version</c> 欄位，預設 0。
    /// </summary>
    public override void Up()
    {
        Alter.Table("users")
            .AddColumn("token_version").AsInt32().NotNullable().WithDefaultValue(0);
    }

    /// <summary>
    /// 移除 <c>token_version</c> 欄位。
    /// </summary>
    public override void Down()
    {
        Delete.Column("token_version").FromTable("users");
    }
}
