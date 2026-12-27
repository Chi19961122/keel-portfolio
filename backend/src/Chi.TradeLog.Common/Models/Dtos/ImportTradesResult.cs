namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 批次匯入交易的結果。
/// </summary>
public class ImportTradesResult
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
    /// 代號對不到商品規格的筆數（<c>point_value</c> 以 1 計算——1× 對股票是正確的，
    /// 但對「寫法未被正規化涵蓋」的合約代號就是靜默錯價，故必須讓使用者知道發生了什麼，
    /// 不可以讓 fallback 無聲發生）。
    /// </summary>
    public int UnmatchedRowCount { get; init; }

    /// <summary>
    /// 對不到規格的代號清單（去重，依出現順序）。
    /// </summary>
    public IReadOnlyList<string> UnmatchedSymbols { get; init; } = [];
}
