namespace Chi.TradeLog.Common.Enums;

/// <summary>
/// AI 寫入工具的結果狀態。
/// </summary>
public enum AiWriteStatus
{
    /// <summary>
    /// 已寫入（新增內容，或帶了有效確認碼的修改）。
    /// </summary>
    Written,

    /// <summary>
    /// 會修改既有內容：只回差異與確認碼，尚未寫入，要使用者同意後再帶確認碼呼叫。
    /// </summary>
    NeedsConfirmation,

    /// <summary>
    /// 確認碼無效、過期，或內容在預覽之後被改過：尚未寫入，要重新預覽。
    /// </summary>
    ConfirmationInvalid,

    /// <summary>
    /// 內容與現在相同，不需要寫入。
    /// </summary>
    Unchanged,

    /// <summary>
    /// 找不到交易（或目標帳戶），或不屬於這位使用者。
    /// </summary>
    NotFound,
}
