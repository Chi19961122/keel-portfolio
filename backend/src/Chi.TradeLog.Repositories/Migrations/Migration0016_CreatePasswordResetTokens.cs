using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 建立 <c>password_reset_tokens</c> 資料表（忘記密碼流程，無寄信版）。
/// 狀態機：<c>token_hash IS NULL</c>＝使用者按下忘記密碼的「待處理申請」；
/// admin 產生連結時填入 <c>token_hash/issued_at/expires_at</c>（已發放）；重設成功填 <c>used_at</c>（已使用）。
/// DB 僅存 token 的 SHA-256 雜湊，明文不落庫。
/// </summary>
[Migration(16, "建立 password_reset_tokens 資料表")]
public class Migration0016_CreatePasswordResetTokens : Migration
{
    /// <summary>
    /// 建立資料表、使用者外鍵（刪除使用者時串接刪除其重設申請）與 user_id 索引。
    /// </summary>
    public override void Up()
    {
        Create.Table("password_reset_tokens")
            .WithColumn("id").AsInt64().PrimaryKey().Identity()
            .WithColumn("user_id").AsInt64().NotNullable()
            // token 的 SHA-256（hex）；待處理申請時為 NULL，admin 產生連結後填入。
            .WithColumn("token_hash").AsString(256).Nullable()
            // 使用者提出申請的時間（一律有值）。
            .WithColumn("requested_at").AsDateTimeOffset().NotNullable()
            // admin 產生連結的時間；未發放前為 NULL。
            .WithColumn("issued_at").AsDateTimeOffset().Nullable()
            // 連結到期時間（發放時 = issued_at + 24h）；未發放前為 NULL。
            .WithColumn("expires_at").AsDateTimeOffset().Nullable()
            // 重設成功的時間（一次性：非 NULL 即代表已使用）；未使用前為 NULL。
            .WithColumn("used_at").AsDateTimeOffset().Nullable();

        // 刪除使用者時串接刪除其所有重設申請。
        Execute.Sql("ALTER TABLE password_reset_tokens ADD CONSTRAINT fk_password_reset_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;");
        // 以 user_id 查詢待處理申請（forgot-password 去重、admin 產生連結）。
        Create.Index("ix_password_reset_tokens_user").OnTable("password_reset_tokens").OnColumn("user_id").Ascending();
    }

    /// <summary>
    /// 移除資料表。
    /// </summary>
    public override void Down()
    {
        Delete.Table("password_reset_tokens");
    }
}
