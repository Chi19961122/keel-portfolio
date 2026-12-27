using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Instruments;

namespace Chi.TradeLog.Tests.TestDoubles;

/// <summary>
/// 共用的 <see cref="IInstrumentRepository"/> 測試替身：預設帶 MNQ/MES 兩檔合約規格
/// （point value/tick size 與 Migration0017 seed 一致），可由呼叫端覆寫整份清單。
/// </summary>
public class StubInstrumentRepository : IInstrumentRepository
{
    /// <summary>
    /// GetAllAsync 要回傳的商品規格清單（預設 MNQ／MES）。
    /// </summary>
    public IReadOnlyList<InstrumentDataModel> Instruments { get; set; } =
    [
        new() { Symbol = "MNQ", Name = "Micro E-mini Nasdaq-100", PointValue = 2m, TickSize = 0.25m, RoundTripFee = 1.34m },
        new() { Symbol = "MES", Name = "Micro E-mini S&P 500", PointValue = 5m, TickSize = 0.25m, RoundTripFee = 1.34m },
    ];

    /// <summary>
    /// 回傳 <see cref="Instruments"/>。
    /// </summary>
    public Task<IReadOnlyList<InstrumentDataModel>> GetAllAsync(CancellationToken cancellationToken = default)
        => Task.FromResult(Instruments);
}
