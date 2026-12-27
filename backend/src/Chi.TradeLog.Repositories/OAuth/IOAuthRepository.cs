using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;

namespace Chi.TradeLog.Repositories.OAuth;

/// <summary>
/// MCP OAuth 的資料存取（授權碼、連線與通行證）。只存雜湊，明文不進資料層。
/// </summary>
public interface IOAuthRepository
{
    /// <summary>
    /// 新增一次性授權碼，並順手清掉該使用者已過期的授權碼。
    /// </summary>
    Task InsertAuthorizationCodeAsync(OAuthAuthorizationCodeDataModel code, CancellationToken cancellationToken = default);

    /// <summary>
    /// 兌換授權碼：尚未使用且未過期時，原子地標記為已使用並回傳；否則回傳 <c>null</c>。
    /// </summary>
    Task<OAuthAuthorizationCodeDataModel?> RedeemAuthorizationCodeAsync(string codeHash, DateTimeOffset now, CancellationToken cancellationToken = default);

    /// <summary>
    /// 以雜湊找出授權碼（不論是否已使用或過期）；用來判斷授權碼是否被重用。
    /// </summary>
    Task<OAuthAuthorizationCodeDataModel?> FindAuthorizationCodeAsync(string codeHash, CancellationToken cancellationToken = default);

    /// <summary>
    /// 以已兌換的授權碼建立連線並發放第一組通行證（同一個交易），回傳連線 ID。
    /// </summary>
    Task<long> CreateGrantWithTokensAsync(
        OAuthAuthorizationCodeDataModel code,
        OAuthTokenIssueCondition tokens,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 輪替換發通行證：舊的尚未用過、未過期且連線有效時，標記為已用並發放新的一組（同一個交易），
    /// 回傳連線身分；否則回傳 <c>null</c>，什麼都不寫。帶了 <paramref name="clientId"/> 時必須與連線的客戶端相同。
    /// </summary>
    Task<OAuthTokenIdentityDataModel?> RotateRefreshTokenAsync(
        string refreshTokenHash,
        string? clientId,
        OAuthTokenIssueCondition tokens,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 若換發通行證存在且已用過（被重用），回傳其連線 ID；否則回傳 <c>null</c>。
    /// </summary>
    Task<long?> FindRotatedRefreshTokenGrantAsync(string refreshTokenHash, CancellationToken cancellationToken = default);

    /// <summary>
    /// 以雜湊找出有效的存取通行證（未過期、連線未撤銷）與使用者身分；找不到回傳 <c>null</c>。
    /// </summary>
    Task<OAuthTokenIdentityDataModel?> FindActiveAccessTokenAsync(string accessTokenHash, DateTimeOffset now, CancellationToken cancellationToken = default);

    /// <summary>
    /// 更新連線最後使用時間（只在距上次超過 <paramref name="minInterval"/> 時才寫入）。
    /// </summary>
    Task TouchGrantAsync(long grantId, DateTimeOffset usedAt, TimeSpan minInterval, CancellationToken cancellationToken = default);

    /// <summary>
    /// 列出使用者尚未中斷的連線，新的在前。
    /// </summary>
    Task<IReadOnlyList<OAuthGrantDataModel>> ListActiveGrantsAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 使用者中斷自己的一個連線；不存在、不屬於該使用者或已中斷時回傳 <c>false</c>。
    /// </summary>
    Task<bool> RevokeGrantAsync(long grantId, long userId, DateTimeOffset revokedAt, CancellationToken cancellationToken = default);

    /// <summary>
    /// 系統撤銷連線（偵測到授權碼或換發通行證被重用時）。
    /// </summary>
    Task RevokeGrantBySystemAsync(long grantId, DateTimeOffset revokedAt, CancellationToken cancellationToken = default);
}
