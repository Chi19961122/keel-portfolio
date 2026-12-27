namespace Chi.TradeLog.Repositories.Instruments;

/// <summary>
/// 公開版僅展示這六檔 ETF。參考價只供模擬資料估值，不代表實際行情。
/// </summary>
internal static class PortfolioFunds
{
    internal record Fund(string Symbol, string Name, decimal ReferencePrice);

    internal static readonly Fund[] Core =
    [
        new("0050", "元大台灣50", 68.50m),
        new("006208", "富邦台50", 132.40m),
        new("00692", "富邦公司治理", 54.30m)
    ];

    internal static readonly Fund[] Income =
    [
        new("0056", "元大高股息", 37.60m),
        new("00878", "國泰永續高股息", 22.10m),
        new("00713", "元大台灣高息低波", 51.80m)
    ];

    internal static readonly Fund[] All = [.. Core, .. Income];
}
