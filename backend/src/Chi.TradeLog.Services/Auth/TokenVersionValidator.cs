namespace Chi.TradeLog.Services.Auth;

/// <summary>
/// 權杖版本號比對邏輯（供 JWT <c>OnTokenValidated</c> 使用）。
/// 抽成純函式以便單元測試「版本相符通過／不符拒絕／ver 缺失拒絕」。
/// </summary>
public static class TokenVersionValidator
{
    /// <summary>
    /// 判斷權杖攜帶的 <c>ver</c> claim 是否等於資料庫當前的權杖版本號。
    /// <paramref name="verClaim"/> 缺失或非整數、<paramref name="currentVersion"/> 為 <c>null</c>
    /// （查無使用者）、或兩者不相等時皆回傳 <c>false</c>（呼叫端據此令權杖失效）。
    /// </summary>
    public static bool IsCurrent(string? verClaim, int? currentVersion)
    {
        if (string.IsNullOrEmpty(verClaim) || int.TryParse(verClaim, out var ver) is false)
        {
            return false;
        }

        return currentVersion is int current && current == ver;
    }
}
