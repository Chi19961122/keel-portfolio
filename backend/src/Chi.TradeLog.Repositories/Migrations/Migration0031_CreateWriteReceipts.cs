using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 為新增交易、批次匯入與資金帳目保存最小寫入回執。既有紀錄不回填。
/// </summary>
[Migration(31, "建立按使用者隔離的寫入回執，避免回應遺失後重複入帳")]
public class Migration0031_CreateWriteReceipts : Migration
{
    /// <summary>
    /// 同一人每個請求只能有一筆回執。結果在同一個資料庫交易內由待寫入更新為主鍵或匯入筆數。
    /// </summary>
    public override void Up()
    {
        Execute.Sql("""
            CREATE TABLE write_receipts (
                user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                request_id uuid NOT NULL,
                operation varchar(16) NOT NULL CHECK (operation IN ('trade', 'import', 'transaction')),
                payload_hash bytea NOT NULL CHECK (octet_length(payload_hash) = 32),
                result bigint NULL CHECK (result > 0),
                created_at timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY (user_id, request_id)
            );
            """);
    }

    /// <summary>
    /// 已有回執時拒絕刪除，避免降版後再重試造成重複入帳。
    /// </summary>
    public override void Down()
    {
        Execute.Sql("""
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM write_receipts) THEN
                    RAISE EXCEPTION '已有寫入回執，無法安全降版。';
                END IF;
            END $$;
            """);
        Delete.Table("write_receipts");
    }
}
