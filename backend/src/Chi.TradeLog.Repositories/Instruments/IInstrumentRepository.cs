using Chi.TradeLog.Common.Models.DataModels;

namespace Chi.TradeLog.Repositories.Instruments;

/// <summary>
/// 期貨商品規格資料存取層（Repository）。
/// <c>instruments</c> 是**全域共用**的規格表（無 user_id），故不以使用者為範圍。
/// </summary>
public interface IInstrumentRepository
{
    /// <summary>
    /// 取得全部商品規格，依代號排序。
    /// </summary>
    Task<IReadOnlyList<InstrumentDataModel>> GetAllAsync(CancellationToken cancellationToken = default);
}
