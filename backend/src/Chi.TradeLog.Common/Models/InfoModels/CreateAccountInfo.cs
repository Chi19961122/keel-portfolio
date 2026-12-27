namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// 新增帳戶的資訊模型（InfoModel）。
/// </summary>
public class CreateAccountInfo
{
    /// <summary>
    /// 所屬平台 id。
    /// </summary>
    public string PlatformId { get; set; } = string.Empty;

    /// <summary>
    /// 帳戶名稱。
    /// </summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// prop firm 方案大小（選填）。
    /// </summary>
    public decimal? PlanSize { get; set; }

    /// <summary>
    /// 帳戶階段（選填；未指定時 Service 帶入預設 <c>Evaluation</c>）。
    /// </summary>
    public string? Stage { get; set; }

    /// <summary>
    /// 帳戶狀態（選填；未指定時 Service 帶入預設 <c>Active</c>）。
    /// </summary>
    public string? Status { get; set; }

    /// <summary>
    /// 開戶日（選填）。
    /// </summary>
    public DateOnly? OpenedOn { get; set; }
}
