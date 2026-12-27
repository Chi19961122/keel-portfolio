namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 全資料匯出回應模型（ViewModel）。包含本人全部資料，供備份／轉移使用。
/// </summary>
public class ExportViewModel
{
    /// <summary>
    /// 版本 2 開始涵蓋每日總結及帳本。舊版沒有版本欄位。
    /// </summary>
    public int FormatVersion => 2;

    /// <summary>
    /// 由匯出清單直接統計，供下載後逐類核對。
    /// </summary>
    public IReadOnlyDictionary<string, int> Counts => new Dictionary<string, int>
    {
        ["trades"] = Trades.Count,
        ["journals"] = Journals.Count,
        ["transactions"] = Transactions.Count,
        ["dailySummaries"] = DailySummaries.Count,
    };

    /// <summary>
    /// 匯出時間（UTC）。
    /// </summary>
    public DateTimeOffset ExportedAt { get; init; }

    /// <summary>
    /// 設定（平台、帳戶與標籤）。
    /// </summary>
    public SettingsViewModel Settings { get; init; } = new();

    /// <summary>
    /// 全部交易。
    /// </summary>
    public IReadOnlyList<TradeViewModel> Trades { get; init; } = [];

    /// <summary>
    /// 全部交易筆記（含完整 notes），一筆交易至多一篇，以 <c>tradeId</c> 對回 <see cref="Trades"/>。
    /// 只來自 <c>trade_journals</c>；凍結的舊日記與 legacy 孤兒副本不匯出。
    /// </summary>
    public IReadOnlyList<TradeJournalExportViewModel> Journals { get; init; } = [];

    /// <summary>
    /// 本人所有每日總結，保留 HTML、圖片及無交易日。
    /// </summary>
    public IReadOnlyList<DailySummaryViewModel> DailySummaries { get; init; } = [];

    /// <summary>
    /// 全部資金流水，含封存帳戶及帶正負號的原始金額。
    /// </summary>
    public IReadOnlyList<AccountTransactionViewModel> Transactions { get; init; } = [];

    /// <summary>
    /// 紀律規則 JSON（未設定時為 <c>null</c>）。
    /// </summary>
    public string? DisciplineRules { get; init; }
}
