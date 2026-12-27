namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 帳戶資料傳輸物件（Dto）。
/// </summary>
public class AccountDto
{
    /// <summary>
    /// 帳戶 id。
    /// </summary>
    public string Id { get; set; } = string.Empty;

    /// <summary>
    /// 帳戶名稱。
    /// </summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// prop firm 方案大小；未設定時為 <c>null</c>。
    /// </summary>
    public decimal? PlanSize { get; set; }

    /// <summary>
    /// 帳戶階段（<c>Evaluation</c> / <c>Funded</c>）。
    /// </summary>
    public string Stage { get; set; } = string.Empty;

    /// <summary>
    /// 帳戶狀態（<c>Active</c> / <c>Passed</c> / <c>Blown</c> / <c>Closed</c>）。
    /// </summary>
    public string Status { get; set; } = string.Empty;

    /// <summary>
    /// 開戶日；未設定時為 <c>null</c>。
    /// </summary>
    public DateOnly? OpenedOn { get; set; }

    /// <summary>
    /// 封存時間（UTC）；<c>null</c> 代表未封存。
    /// </summary>
    public DateTimeOffset? ArchivedAt { get; set; }
}
