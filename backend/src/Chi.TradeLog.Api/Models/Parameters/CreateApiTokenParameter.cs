namespace Chi.TradeLog.Api.Models.Parameters;

/// <summary>
/// 建立個人存取金鑰的請求參數（Parameter）。
/// </summary>
public class CreateApiTokenParameter
{
    /// <summary>
    /// 金鑰名稱（例：「家裡電腦的 Claude」），1–64 字。
    /// </summary>
    public string Name { get; init; } = string.Empty;
}
