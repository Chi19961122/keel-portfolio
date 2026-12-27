namespace Chi.TradeLog.Common.Models.Conditions;

/// <summary>
/// 單筆交易筆記查詢條件（Condition）— 以交易 id ＋ 使用者 id 定位，兩者缺一不可。
/// </summary>
public class TradeJournalCondition
{
    /// <summary>
    /// 資料所屬使用者 ID（多租戶隔離範圍）。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 交易 id。
    /// </summary>
    public long TradeId { get; set; }
}
