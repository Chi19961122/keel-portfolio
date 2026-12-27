namespace Chi.TradeLog.Common.Models.DataModels;

/// <summary>
/// 帳戶資料模型（DataModel）— 對應 <c>accounts</c> 資料表。
/// </summary>
public class AccountDataModel
{
    /// <summary>
    /// 資料所屬使用者 ID。
    /// </summary>
    public long UserId { get; set; }

    /// <summary>
    /// 帳戶 id（如 <c>a1</c>）。
    /// </summary>
    public string Id { get; set; } = string.Empty;

    /// <summary>
    /// 所屬平台 id。
    /// </summary>
    public string PlatformId { get; set; } = string.Empty;

    /// <summary>
    /// 帳戶名稱。
    /// </summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// prop firm 方案大小（50000／100000／150000…）；未設定時為 <c>null</c>。
    /// </summary>
    public decimal? PlanSize { get; set; }

    /// <summary>
    /// 帳戶階段（見 <see cref="AccountStages"/>）。
    /// </summary>
    public string Stage { get; set; } = AccountStages.Evaluation;

    /// <summary>
    /// 帳戶狀態（見 <see cref="AccountStatuses"/>）。
    /// </summary>
    public string Status { get; set; } = AccountStatuses.Active;

    /// <summary>
    /// 開戶日（購買該 prop firm 帳號的日期）；未設定時為 <c>null</c>。
    /// </summary>
    public DateOnly? OpenedOn { get; set; }

    /// <summary>
    /// 封存時間（UTC）；<c>null</c> 代表未封存。
    /// </summary>
    public DateTimeOffset? ArchivedAt { get; set; }
}
