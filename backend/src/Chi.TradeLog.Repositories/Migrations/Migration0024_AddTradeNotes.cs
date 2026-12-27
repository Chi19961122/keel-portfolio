using FluentMigrator;

namespace Chi.TradeLog.Repositories.Migrations;

/// <summary>
/// 為 <c>trades</c> 加上選填的單行備註欄位 <c>notes</c>。
/// <para>
/// 動機：「數字」與「敘事」原本是兩條不相通的流程——剛記完一筆交易想補一句
/// 「這筆追高了」，得先存交易、再翻到日誌頁另外建一則日記。此欄讓最短的那句話
/// 留在交易本身。
/// </para>
/// <para>
/// <b>刻意 nullable 且不回填</b>：<c>NULL</c> 代表「從來沒寫過」，與空字串（「寫了又刪掉」）
/// 語意不同。若把舊資料回填成空字串，兩者就永遠分不開了——UI 會把所有既有交易都當成
/// 「有一則空備註」。舊列一律維持 <c>NULL</c>。
/// </para>
/// <para>
/// <b>純文字，不是 HTML</b>：與日記的 <c>notes</c>（走 HTML 白名單消毒）不同，此欄位是單行
/// 備註，一律以純文字存取；長度上限由 validator 把關（見 <c>TradeLimits.NotesMaxLength</c>）。
/// </para>
/// </summary>
[Migration(24, "trades 加入選填單行備註 notes")]
public class Migration0024_AddTradeNotes : Migration
{
    /// <summary>
    /// 新增可為 <c>null</c> 的 <c>notes</c> 欄位（不設預設值，舊列維持 <c>NULL</c>）。
    /// </summary>
    public override void Up()
    {
        Alter.Table("trades")
            .AddColumn("notes").AsCustom("text").Nullable();
    }

    /// <summary>
    /// 移除欄位。
    /// </summary>
    public override void Down()
    {
        Delete.Column("notes").FromTable("trades");
    }
}
