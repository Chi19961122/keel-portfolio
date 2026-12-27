namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// 資金帳本流水查詢資訊模型（InfoModel）— Controller 轉自 Parameter，傳給 Service。
/// </summary>
public class AccountTransactionQueryInfo
{
    /// <summary>
    /// 發出請求的使用者 ID（由 Controller 依 JWT 填入）。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 要查詢的帳戶 ID 清單；空清單代表不限帳戶（該使用者的全部流水）。
    /// </summary>
    public IReadOnlyList<string> AccountIds { get; set; } = [];
}
