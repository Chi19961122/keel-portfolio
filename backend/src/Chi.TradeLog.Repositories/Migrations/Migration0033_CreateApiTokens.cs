using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 建立 <c>api_tokens</c> 資料表：個人存取金鑰（給 MCP 等 AI 工具連線用）。
/// DB 只存金鑰的 SHA-256 雜湊與顯示用前綴，明文只在建立時回傳一次。
/// </summary>
[Migration(33, "建立 api_tokens 資料表")]
public class Migration0033_CreateApiTokens : Migration
{
    /// <summary>
    /// 建立資料表、使用者外鍵（刪除使用者時串接刪除其金鑰）、雜湊唯一索引與 user_id 索引。
    /// </summary>
    public override void Up()
    {
        Create.Table("api_tokens")
            .WithColumn("id").AsInt64().PrimaryKey("pk_api_tokens").Identity()
            .WithColumn("user_id").AsInt64().NotNullable()
            // 使用者自訂的名稱（例：「家裡電腦的 Claude」），方便辨認與撤銷。
            .WithColumn("name").AsString(64).NotNullable()
            // 金鑰明文的 SHA-256（小寫 hex，64 字元）。
            .WithColumn("token_hash").AsString(64).NotNullable()
            // 金鑰開頭幾個字元，只供畫面辨認，不足以還原金鑰。
            .WithColumn("token_prefix").AsString(24).NotNullable()
            .WithColumn("created_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime)
            // 最後一次成功驗證的時間；從未使用為 NULL。為減少寫入，最多每 5 分鐘更新一次。
            .WithColumn("last_used_at").AsDateTimeOffset().Nullable()
            // 撤銷時間；非 NULL 即失效（保留列供稽核）。
            .WithColumn("revoked_at").AsDateTimeOffset().Nullable();

        Execute.Sql("ALTER TABLE api_tokens ADD CONSTRAINT fk_api_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;");
        Create.Index("uq_api_tokens_token_hash").OnTable("api_tokens").OnColumn("token_hash").Unique();
        Create.Index("ix_api_tokens_user_id").OnTable("api_tokens").OnColumn("user_id").Ascending();
    }

    /// <summary>
    /// 移除資料表。
    /// </summary>
    public override void Down()
    {
        Delete.Table("api_tokens");
    }
}
