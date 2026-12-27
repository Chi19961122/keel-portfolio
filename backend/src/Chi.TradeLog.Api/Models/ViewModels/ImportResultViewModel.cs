namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 批次匯入結果回應模型（ViewModel）。
/// </summary>
public class ImportResultViewModel
{
    /// <summary>
    /// 實際新增的交易筆數。
    /// </summary>
    public int Imported { get; init; }

    /// <summary>
    /// 已隨交易寫入目前使用者標籤選單的名稱。過長的標籤仍完整保存在交易內。
    /// </summary>
    public IReadOnlyList<string> CatalogTags { get; init; } = [];

    /// <summary>
    /// 代號對不到商品規格的筆數（以 1× 計算損益；前端據此顯示明確提示，不得靜默）。
    /// </summary>
    public int UnmatchedRowCount { get; init; }

    /// <summary>
    /// 對不到規格的代號清單（去重）。
    /// </summary>
    public IReadOnlyList<string> UnmatchedSymbols { get; init; } = [];
}
