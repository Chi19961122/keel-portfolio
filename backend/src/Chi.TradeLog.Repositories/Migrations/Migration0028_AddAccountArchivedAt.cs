using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 帳戶封存：<c>accounts</c> 新增可為 null 的 <c>archived_at</c>（有值＝已封存，同時記下封存時間）。
/// <para>
/// 封存與 <c>status</c>（Active／Passed／Blown／Closed）是兩件事：<c>status</c> 描述帳戶的生命週期，
/// 封存只決定「要不要出現在日常選單」。封存**不刪、不改**任何交易、日記或資金流水，
/// 也不影響 Dashboard／報表的「全部」彙總，純粹是顯示層的收納。
/// </para>
/// <para>
/// 只加欄位、不動既有列（既有帳戶全為 <c>NULL</c>＝未封存），可安全回滾。
/// </para>
/// </summary>
[Migration(28, "accounts 新增 archived_at（帳戶封存）")]
public class Migration0028_AddAccountArchivedAt : Migration
{
    /// <summary>
    /// 新增 <c>archived_at</c> 欄位。
    /// </summary>
    public override void Up()
    {
        Alter.Table("accounts")
            .AddColumn("archived_at").AsCustom("timestamptz").Nullable();
    }

    /// <summary>
    /// 移除 <c>archived_at</c> 欄位。
    /// </summary>
    public override void Down()
    {
        Delete.Column("archived_at").FromTable("accounts");
    }
}
