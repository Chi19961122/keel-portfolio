namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 已連線的 AI 應用程式（ViewModel）。
/// </summary>
public class OAuthGrantViewModel
{
    /// <summary>
    /// 連線 ID。
    /// </summary>
    public long Id { get; set; }

    /// <summary>
    /// 客戶端名稱（例：Claude）。
    /// </summary>
    public string ClientName { get; set; } = string.Empty;

    /// <summary>
    /// 客戶端主機（例：claude.ai）。
    /// </summary>
    public string ClientHost { get; set; } = string.Empty;

    /// <summary>
    /// 授與的權限範圍。
    /// </summary>
    public IReadOnlyList<string> Scopes { get; set; } = [];

    /// <summary>
    /// 連線時間。
    /// </summary>
    public DateTimeOffset CreatedAt { get; set; }

    /// <summary>
    /// 最後使用時間。
    /// </summary>
    public DateTimeOffset? LastUsedAt { get; set; }
}
