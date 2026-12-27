namespace Chi.TradeLog.Services.Sanitization;

/// <summary>
/// 日記筆記（notes）HTML 消毒器。
/// </summary>
public interface INotesSanitizer
{
    /// <summary>
    /// 依白名單消毒 notes HTML，移除不在白名單內的標籤與屬性。
    /// </summary>
    string Sanitize(string? html);
}
