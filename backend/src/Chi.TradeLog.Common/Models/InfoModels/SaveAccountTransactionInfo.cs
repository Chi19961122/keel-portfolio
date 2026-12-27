namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// 新增／編輯資金帳本流水的資訊模型（InfoModel）— Controller 轉自 Parameter，傳給 Service。
/// <see cref="Amount"/> 為 API 收到的**正數**金額，入庫符號由 Service 依 <see cref="Type"/> 決定。
/// 編輯時 <see cref="AccountId"/> 不生效（沿用原帳戶，避免改綁到其他帳戶）。
/// </summary>
public class SaveAccountTransactionInfo
{
    /// <summary>
    /// 發出請求的使用者 ID（由 Controller 依 JWT 填入）。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 寫入的帳戶 id（新增時必填）。
    /// </summary>
    public string AccountId { get; set; } = string.Empty;

    /// <summary>
    /// 流水類型。
    /// </summary>
    public string Type { get; set; } = string.Empty;

    /// <summary>
    /// 金額（正數；符號由 Service 依類型決定）。
    /// </summary>
    public decimal Amount { get; set; }

    /// <summary>
    /// 發生日期。
    /// </summary>
    public DateOnly OccurredOn { get; set; }

    /// <summary>
    /// 備註（選填，純文字）。
    /// </summary>
    public string? Note { get; set; }
}
