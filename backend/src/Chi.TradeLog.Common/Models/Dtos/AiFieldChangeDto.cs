namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 一個欄位的修改前後（給使用者確認用的差異）。
/// </summary>
public class AiFieldChangeDto
{
    /// <summary>
    /// 欄位名稱。
    /// </summary>
    public string Field { get; set; } = string.Empty;

    /// <summary>
    /// 修改前（顯示用文字；沒有值為 <c>null</c>）。
    /// </summary>
    public string? Before { get; set; }

    /// <summary>
    /// 修改後（顯示用文字；沒有值為 <c>null</c>）。
    /// </summary>
    public string? After { get; set; }
}
