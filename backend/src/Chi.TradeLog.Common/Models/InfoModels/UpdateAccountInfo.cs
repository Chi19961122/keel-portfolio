namespace Chi.TradeLog.Common.Models.InfoModels;

/// <summary>
/// 編輯帳戶的資訊模型（InfoModel）。
/// <para>
/// 採**部分更新（partial update）**語意：除名稱外，其餘欄位為 <c>null</c> 代表「不變更」，
/// 沿用資料庫既有值。此語意讓既有前端只送 <c>{ name }</c> 的改名請求不會把
/// stage／status 洗成預設值（相容擴充原則）。
/// </para>
/// </summary>
public class UpdateAccountInfo
{
    /// <summary>
    /// 帳戶名稱（必填）。
    /// </summary>
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// prop firm 方案大小；<c>null</c> 代表不變更。
    /// </summary>
    public decimal? PlanSize { get; set; }

    /// <summary>
    /// 明確清除方案大小。未送此旗標時，省略欄位與 null 仍表示保留既有值。
    /// </summary>
    public bool ClearPlanSize { get; set; }

    /// <summary>
    /// 帳戶階段；<c>null</c> 代表不變更。
    /// </summary>
    public string? Stage { get; set; }

    /// <summary>
    /// 帳戶狀態；<c>null</c> 代表不變更。
    /// </summary>
    public string? Status { get; set; }

    /// <summary>
    /// 開戶日；<c>null</c> 代表不變更。
    /// </summary>
    public DateOnly? OpenedOn { get; set; }

    /// <summary>
    /// 明確清除開戶日，與填入新日期互斥。
    /// </summary>
    public bool ClearOpenedOn { get; set; }

    /// <summary>
    /// 是否封存：<c>true</c> 封存、<c>false</c> 取消封存；<c>null</c> 代表不變更。
    /// </summary>
    public bool? Archived { get; set; }
}
