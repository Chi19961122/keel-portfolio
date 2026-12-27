namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 新增帳戶的請求參數（Parameter）。平台 id 來自路由。
/// </summary>
public class CreateAccountParameter
{
    /// <summary>
    /// 帳戶名稱。
    /// </summary>
    public string Name { get; init; } = string.Empty;

    /// <summary>
    /// prop firm 方案大小（選填）。
    /// </summary>
    public decimal? PlanSize { get; init; }

    /// <summary>
    /// 帳戶階段（選填；未帶時為 <c>Evaluation</c>）。
    /// </summary>
    public string? Stage { get; init; }

    /// <summary>
    /// 帳戶狀態（選填；未帶時為 <c>Active</c>）。
    /// </summary>
    public string? Status { get; init; }

    /// <summary>
    /// 開戶日（選填）。
    /// </summary>
    public DateOnly? OpenedOn { get; init; }
}
