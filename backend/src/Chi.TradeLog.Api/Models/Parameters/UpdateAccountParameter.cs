namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 編輯帳戶的請求參數（Parameter）。帳戶 id 來自路由。
/// <para>
/// 名稱為必填；其餘欄位**省略（null）代表不變更**，沿用資料庫既有值。
/// 這讓只送 <c>{ name }</c> 的既有改名請求維持相容，不會把階段／狀態洗成預設值。
/// </para>
/// </summary>
public class UpdateAccountParameter
{
    /// <summary>
    /// 帳戶名稱（必填）。
    /// </summary>
    public string Name { get; init; } = string.Empty;

    /// <summary>
    /// prop firm 方案大小；省略代表不變更。
    /// </summary>
    public decimal? PlanSize { get; init; }

    /// <summary>
    /// 明確清除方案大小。未送此旗標時，省略欄位與 null 仍表示保留既有值。
    /// </summary>
    public bool ClearPlanSize { get; init; }

    /// <summary>
    /// 帳戶階段（<c>Evaluation</c> / <c>Funded</c>）；省略代表不變更。
    /// </summary>
    public string? Stage { get; init; }

    /// <summary>
    /// 帳戶狀態（<c>Active</c> / <c>Passed</c> / <c>Blown</c> / <c>Closed</c>）；省略代表不變更。
    /// </summary>
    public string? Status { get; init; }

    /// <summary>
    /// 開戶日；省略代表不變更。
    /// </summary>
    public DateOnly? OpenedOn { get; init; }

    /// <summary>
    /// 明確清除開戶日，與填入新日期互斥。
    /// </summary>
    public bool ClearOpenedOn { get; init; }

    /// <summary>
    /// 是否封存：<c>true</c> 封存、<c>false</c> 取消封存；省略代表不變更。
    /// </summary>
    public bool? Archived { get; init; }
}
