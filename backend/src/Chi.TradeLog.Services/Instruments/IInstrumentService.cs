using Chi.TradeLog.Common.Models.Dtos;

namespace Chi.TradeLog.Services.Instruments;

/// <summary>
/// 期貨商品規格業務邏輯層（Service）。商品規格為全域共用，不以使用者為範圍。
/// </summary>
public interface IInstrumentService
{
    /// <summary>
    /// 取得全部商品規格，依代號排序。
    /// </summary>
    Task<IReadOnlyList<InstrumentDto>> GetInstrumentsAsync(CancellationToken cancellationToken = default);
}
