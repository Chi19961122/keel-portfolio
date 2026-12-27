using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Repositories.Instruments;
using Chi.TradeLog.Services.Mapping;

namespace Chi.TradeLog.Services.Instruments;

/// <summary>
/// 商品規格 Service 實作。把 DataModel 轉為 Dto 回傳；規格為全域資料，無使用者範圍。
/// </summary>
public class InstrumentService : IInstrumentService
{
    private readonly IInstrumentRepository _repository;

    /// <summary>
    /// 建立商品規格 Service。
    /// </summary>
    public InstrumentService(IInstrumentRepository repository)
    {
        _repository = repository;
    }

    /// <summary>
    /// 取得全部商品規格，依代號排序。
    /// </summary>
    public async Task<IReadOnlyList<InstrumentDto>> GetInstrumentsAsync(CancellationToken cancellationToken = default)
    {
        var data = await _repository.GetAllAsync(cancellationToken);
        return data.Select(ServiceMapper.ToDto).ToArray();
    }
}
