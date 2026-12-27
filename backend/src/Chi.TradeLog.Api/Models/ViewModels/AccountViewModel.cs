namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 帳戶回應模型（ViewModel）。
/// </summary>
public class AccountViewModel
{
    /// <summary>
    /// 帳戶 id。
    /// </summary>
    public string Id { get; init; } = string.Empty;

    /// <summary>
    /// 帳戶名稱。
    /// </summary>
    public string Name { get; init; } = string.Empty;

    /// <summary>
    /// prop firm 方案大小（50000／100000／150000…）；未設定時為 <c>null</c>。
    /// </summary>
    public decimal? PlanSize { get; init; }

    /// <summary>
    /// 帳戶階段：<c>Evaluation</c> / <c>Funded</c>。
    /// </summary>
    public string Stage { get; init; } = string.Empty;

    /// <summary>
    /// 帳戶狀態：<c>Active</c> / <c>Passed</c> / <c>Blown</c> / <c>Closed</c>。
    /// </summary>
    public string Status { get; init; } = string.Empty;

    /// <summary>
    /// 開戶日（ISO <c>yyyy-MM-dd</c>）；未設定時為 <c>null</c>。
    /// </summary>
    public DateOnly? OpenedOn { get; init; }

    /// <summary>
    /// 封存時間（ISO 8601，UTC）；未封存時為 <c>null</c>。
    /// </summary>
    public DateTimeOffset? ArchivedAt { get; init; }
}
