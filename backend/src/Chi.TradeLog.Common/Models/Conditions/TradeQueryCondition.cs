namespace Chi.TradeLog.Common.Models.Conditions;

/// <summary>
/// 交易查詢條件（Condition）— Service 轉自 InfoModel，傳給 Repository 作為查詢條件。
/// </summary>
public class TradeQueryCondition
{
    /// <summary>
    /// 資料所屬使用者 ID（多租戶隔離範圍）。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 要查詢的帳戶 ID 清單。
    /// </summary>
    public IReadOnlyList<string> AccountIds { get; set; } = [];

    /// <summary>
    /// 指定日期時只取該交易日尚無逐筆筆記的交易。一般清單與匯出不指定。
    /// </summary>
    public DateOnly? MissingJournalOn { get; set; }
}
