namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// AI 修改既有交易（InfoModel）：<see cref="Trade"/> 是套用修改後的完整交易內容。
/// </summary>
public class AiTradeUpdateInfo
{
    /// <summary>
    /// 交易 ID。
    /// </summary>
    public long TradeId { get; set; }

    /// <summary>
    /// 修改後的完整交易內容（含 UserId；未修改的欄位沿用原值）。
    /// </summary>
    public SaveTradeInfo Trade { get; set; } = new();

    /// <summary>
    /// 預覽回傳的確認碼；沒有時只回差異。
    /// </summary>
    public string? ConfirmToken { get; set; }
}
