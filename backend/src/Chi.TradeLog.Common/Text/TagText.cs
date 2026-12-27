namespace Chi.TradeLog.Common.Text;

/// <summary>
/// 標籤目錄的名稱限制與匯入規則。交易本身的 text[] 不受目錄的 varchar(64) 限制。
/// </summary>
public static class TagText
{
    /// <summary>
    /// 依 PostgreSQL 的 Unicode 字元數計算，包含代理對的字元只算一次。
    /// </summary>
    public static bool FitsCatalog(string name) => name.EnumerateRunes().Count() <= 64;

    /// <summary>
    /// 取出可用於目錄的不同名稱，固定順序以減少同時匯入相同標籤的鎖定衝突。
    /// </summary>
    public static string[] CatalogNames(IEnumerable<string> tags) =>
        tags.Where(tag => !string.IsNullOrWhiteSpace(tag))
            .Select(tag => tag.Trim())
            .Where(FitsCatalog)
            .Distinct(StringComparer.Ordinal)
            .Order(StringComparer.Ordinal)
            .ToArray();
}
