namespace Chi.TradeLog.Common.Models;

/// <summary>
/// Keel MCP 的 OAuth 權限範圍（scope）。
/// </summary>
public static class OAuthScopes
{
    /// <summary>
    /// 讀取：查詢帳戶、商品、交易與統計。
    /// </summary>
    public const string Read = "keel:read";

    /// <summary>
    /// 寫入：新增交易（第三階段的筆記、每日總結與確認後修改也歸此範圍）。
    /// </summary>
    public const string Write = "keel:write";

    /// <summary>
    /// 支援的全部範圍。
    /// </summary>
    public static readonly string[] All = [Read, Write];

    /// <summary>
    /// 以空白分隔的全部範圍（<c>WWW-Authenticate</c> 的 <c>scope</c> 參數用）。
    /// </summary>
    public static string AllAsString => string.Join(' ', All);
}
