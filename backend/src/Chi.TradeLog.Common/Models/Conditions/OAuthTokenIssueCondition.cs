namespace Chi.TradeLog.Common.Models.Conditions;

/// <summary>
/// 發放一組存取與換發通行證的條件（Condition）：只帶雜湊與到期時間，明文不進資料層。
/// </summary>
public class OAuthTokenIssueCondition
{
    /// <summary>
    /// 存取通行證的 SHA-256。
    /// </summary>
    public string AccessTokenHash { get; set; } = string.Empty;

    /// <summary>
    /// 存取通行證到期時間。
    /// </summary>
    public DateTimeOffset AccessExpiresAt { get; set; }

    /// <summary>
    /// 換發通行證的 SHA-256。
    /// </summary>
    public string RefreshTokenHash { get; set; } = string.Empty;

    /// <summary>
    /// 換發通行證到期時間。
    /// </summary>
    public DateTimeOffset RefreshExpiresAt { get; set; }

    /// <summary>
    /// 發放時間（也用來判斷舊換發通行證是否仍有效）。
    /// </summary>
    public DateTimeOffset IssuedAt { get; set; }
}
