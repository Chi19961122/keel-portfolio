namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 已連線的 AI 應用程式（Dto）。
/// </summary>
public class OAuthGrantDto
{
    /// <summary>
    /// 連線 ID。
    /// </summary>
    public long Id { get; set; }

    /// <summary>
    /// 客戶端名稱。
    /// </summary>
    public string ClientName { get; set; } = string.Empty;

    /// <summary>
    /// 客戶端身分文件網址的主機。
    /// </summary>
    public string ClientHost { get; set; } = string.Empty;

    /// <summary>
    /// 授與的權限範圍。
    /// </summary>
    public IReadOnlyList<string> Scopes { get; set; } = [];

    /// <summary>
    /// 建立時間。
    /// </summary>
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>
    /// 最後使用時間。
    /// </summary>
    public DateTimeOffset? LastUsedAt { get; set; }
}
