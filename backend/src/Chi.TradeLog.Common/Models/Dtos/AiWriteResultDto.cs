using Chi.TradeLog.Common.Enums;

namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// AI 寫入工具的結果（Dto）：狀態、差異、提醒與確認碼。
/// </summary>
public class AiWriteResultDto
{
    /// <summary>
    /// 結果狀態。
    /// </summary>
    public AiWriteStatus Status { get; set; }

    /// <summary>
    /// 修改前後的差異（新增時 Before 為空）。
    /// </summary>
    public IReadOnlyList<AiFieldChangeDto> Changes { get; set; } = [];

    /// <summary>
    /// 需要使用者特別注意的事（例如會刪掉截圖）。
    /// </summary>
    public IReadOnlyList<string> Warnings { get; set; } = [];

    /// <summary>
    /// 需要確認時的確認碼；使用者同意後原樣帶回。
    /// </summary>
    public string? ConfirmToken { get; set; }

    /// <summary>
    /// 修改交易成功後的交易內容。
    /// </summary>
    public TradeDto? Trade { get; set; }
}
