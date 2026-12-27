using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 建立 MCP OAuth 的三張資料表：
/// <c>oauth_grants</c>（使用者同意某個 AI 客戶端連線）、<c>oauth_authorization_codes</c>（一次性授權碼）、
/// <c>oauth_tokens</c>（存取與換發通行證）。授權碼與通行證只存 SHA-256 雜湊，明文不落庫。
/// </summary>
[Migration(34, "建立 OAuth 資料表")]
public class Migration0034_CreateOAuthTables : Migration
{
    /// <summary>
    /// 建立資料表、外鍵與索引。通行證以 (grant_id, user_id) 複合外鍵綁定連線，守住多租戶歸屬。
    /// </summary>
    public override void Up()
    {
        Create.Table("oauth_grants")
            .WithColumn("id").AsInt64().PrimaryKey("pk_oauth_grants").Identity()
            .WithColumn("user_id").AsInt64().NotNullable()
            // 客戶端身分文件網址（CIMD 的 client_id），例如 Claude 的文件網址。
            .WithColumn("client_id").AsString(512).NotNullable()
            // 客戶端身分文件裡的名稱（例：Claude），只供畫面顯示。
            .WithColumn("client_name").AsString(128).NotNullable()
            // 同意的權限範圍，以空白分隔（keel:read keel:write）。
            .WithColumn("scope").AsString(256).NotNullable()
            // 通行證的對象（RFC 8707 resource），即 MCP 網址。
            .WithColumn("resource").AsString(512).NotNullable()
            .WithColumn("created_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime)
            // 最後一次以此連線呼叫 MCP 的時間（最多每 5 分鐘更新一次）。
            .WithColumn("last_used_at").AsDateTimeOffset().Nullable()
            // 中斷時間；非 NULL 即失效，所有通行證一併失效（保留列供稽核）。
            .WithColumn("revoked_at").AsDateTimeOffset().Nullable();

        Execute.Sql("ALTER TABLE oauth_grants ADD CONSTRAINT fk_oauth_grants_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;");
        Execute.Sql("ALTER TABLE oauth_grants ADD CONSTRAINT uq_oauth_grants_id_user UNIQUE (id, user_id);");
        Create.Index("ix_oauth_grants_user_id").OnTable("oauth_grants").OnColumn("user_id").Ascending();

        Create.Table("oauth_authorization_codes")
            // 授權碼明文的 SHA-256（小寫 hex）。
            .WithColumn("code_hash").AsString(64).PrimaryKey("pk_oauth_authorization_codes")
            .WithColumn("user_id").AsInt64().NotNullable()
            .WithColumn("client_id").AsString(512).NotNullable()
            .WithColumn("client_name").AsString(128).NotNullable()
            // 授權請求帶的回呼網址；換發時必須完全相同。
            .WithColumn("redirect_uri").AsString(2048).NotNullable()
            // PKCE S256 的 code_challenge（base64url，43 字元）。
            .WithColumn("code_challenge").AsString(128).NotNullable()
            .WithColumn("scope").AsString(256).NotNullable()
            .WithColumn("resource").AsString(512).NotNullable()
            .WithColumn("created_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime)
            .WithColumn("expires_at").AsDateTimeOffset().NotNullable()
            // 已兌換時間；非 NULL 表示用過，再次出現視為外洩。
            .WithColumn("used_at").AsDateTimeOffset().Nullable()
            // 兌換後建立的連線；授權碼被重用時據此撤銷整個連線。
            .WithColumn("grant_id").AsInt64().Nullable();

        Execute.Sql("ALTER TABLE oauth_authorization_codes ADD CONSTRAINT fk_oauth_codes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;");
        Execute.Sql("ALTER TABLE oauth_authorization_codes ADD CONSTRAINT fk_oauth_codes_grant FOREIGN KEY (grant_id, user_id) REFERENCES oauth_grants(id, user_id) ON DELETE CASCADE;");
        Create.Index("ix_oauth_authorization_codes_user_id").OnTable("oauth_authorization_codes").OnColumn("user_id").Ascending();

        Create.Table("oauth_tokens")
            // 通行證明文的 SHA-256（小寫 hex）。
            .WithColumn("token_hash").AsString(64).PrimaryKey("pk_oauth_tokens")
            .WithColumn("grant_id").AsInt64().NotNullable()
            .WithColumn("user_id").AsInt64().NotNullable()
            // access：呼叫 MCP 用；refresh：換新用（每次換發都輪替）。
            .WithColumn("kind").AsString(8).NotNullable()
            .WithColumn("created_at").AsDateTimeOffset().NotNullable().WithDefault(SystemMethods.CurrentUTCDateTime)
            .WithColumn("expires_at").AsDateTimeOffset().NotNullable()
            // 換發通行證已用過的時間；再次出現視為外洩，整個連線撤銷。
            .WithColumn("rotated_at").AsDateTimeOffset().Nullable();

        Execute.Sql("ALTER TABLE oauth_tokens ADD CONSTRAINT ck_oauth_tokens_kind CHECK (kind IN ('access', 'refresh'));");
        Execute.Sql("ALTER TABLE oauth_tokens ADD CONSTRAINT fk_oauth_tokens_grant FOREIGN KEY (grant_id, user_id) REFERENCES oauth_grants(id, user_id) ON DELETE CASCADE;");
        Create.Index("ix_oauth_tokens_grant_id").OnTable("oauth_tokens").OnColumn("grant_id").Ascending();
    }

    /// <summary>
    /// 移除資料表（先移除參照連線的兩張）。
    /// </summary>
    public override void Down()
    {
        Delete.Table("oauth_tokens");
        Delete.Table("oauth_authorization_codes");
        Delete.Table("oauth_grants");
    }
}
