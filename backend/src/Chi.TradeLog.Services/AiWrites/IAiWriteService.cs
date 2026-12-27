using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;

namespace Chi.TradeLog.Services.AiWrites;

/// <summary>
/// AI（MCP 工具）寫入逐筆筆記、每日總結與修改交易的業務規則：
/// 寫進空白或不存在的紀錄直接寫入；修改既有內容只回差異與確認碼，使用者同意後帶確認碼才寫入。
/// </summary>
public interface IAiWriteService
{
    /// <summary>
    /// 寫入逐筆交易筆記（筆記、情緒、錯誤檢討）。
    /// </summary>
    Task<AiWriteResultDto> SaveTradeJournalAsync(AiTradeJournalChangeInfo info, CancellationToken cancellationToken = default);

    /// <summary>
    /// 寫入每日總結（總結文字、當日情緒）。
    /// </summary>
    Task<AiWriteResultDto> SaveDailySummaryAsync(AiDailySummaryChangeInfo info, CancellationToken cancellationToken = default);

    /// <summary>
    /// 修改既有交易：一律先回差異，帶確認碼才寫入。
    /// </summary>
    Task<AiWriteResultDto> UpdateTradeAsync(AiTradeUpdateInfo info, CancellationToken cancellationToken = default);
}
