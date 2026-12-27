namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// 交易查詢資訊模型（InfoModel）— Controller 轉自 Parameter，傳給 Service。
/// </summary>
public class TradeQueryInfo
{
    /// <summary>
    /// 發出請求的使用者 ID（由 Controller 依 JWT 填入）。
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
