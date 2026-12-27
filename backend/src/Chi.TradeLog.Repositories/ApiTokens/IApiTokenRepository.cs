using Chi.TradeLog.Common.Models.DataModels;

namespace Chi.TradeLog.Repositories.ApiTokens;

/// <summary>
/// 個人存取金鑰 Repository（資料存取層）。所有查詢與寫入都以 user_id 為範圍，驗證時以雜湊查詢。
/// </summary>
public interface IApiTokenRepository
{
    /// <summary>
    /// 新增一把金鑰並回傳新增的列。
    /// </summary>
    Task<ApiTokenDataModel> InsertAsync(
        long userId,
        string name,
        string tokenHash,
        string tokenPrefix,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 列出使用者尚未撤銷的金鑰，新的在前。
    /// </summary>
    Task<IReadOnlyList<ApiTokenDataModel>> ListActiveAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 計算使用者尚未撤銷的金鑰數量。
    /// </summary>
    Task<int> CountActiveAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 撤銷使用者的一把金鑰；金鑰不存在、不屬於該使用者或已撤銷時回傳 <c>false</c>。
    /// </summary>
    Task<bool> RevokeAsync(long id, long userId, DateTimeOffset revokedAt, CancellationToken cancellationToken = default);

    /// <summary>
    /// 以雜湊找出尚未撤銷的金鑰與使用者身分；找不到回傳 <c>null</c>。
    /// </summary>
    Task<ApiTokenIdentityDataModel?> FindActiveByHashAsync(string tokenHash, CancellationToken cancellationToken = default);

    /// <summary>
    /// 更新最後使用時間（只在距上次超過 <paramref name="minInterval"/> 時才寫入，減少每次請求的寫入）。
    /// </summary>
    Task TouchLastUsedAsync(long id, DateTimeOffset usedAt, TimeSpan minInterval, CancellationToken cancellationToken = default);
}
