namespace Chi.TradeLog.Api.Models.ViewModels;

/// <summary>
/// 個人存取金鑰回應（不含明文）。
/// </summary>
public class ApiTokenViewModel
{
    /// <summary>
    /// 金鑰 ID。
    /// </summary>
    public long Id { get; init; }

    /// <summary>
    /// 金鑰名稱。
    /// </summary>
    public string Name { get; init; } = string.Empty;

    /// <summary>
    /// 金鑰開頭幾個字元，供辨認是哪一把。
    /// </summary>
    public string TokenPrefix { get; init; } = string.Empty;

    /// <summary>
    /// 建立時間。
    /// </summary>
    public DateTimeOffset CreatedAt { get; init; }

    /// <summary>
    /// 最後使用時間（約略，最多每 5 分鐘更新一次）；從未使用為 <c>null</c>。
    /// </summary>
    public DateTimeOffset? LastUsedAt { get; init; }
}

/// <summary>
/// 新建立的個人存取金鑰回應：**明文只在這次回應出現**，之後無法再取得。
/// </summary>
public class CreatedApiTokenViewModel : ApiTokenViewModel
{
    /// <summary>
    /// 金鑰明文。
    /// </summary>
    public string Token { get; init; } = string.Empty;
}
