using Chi.TradeLog.Common.Models.Dtos;

namespace Chi.TradeLog.Services.ApiTokens;

/// <summary>
/// 個人存取金鑰業務邏輯：建立、列出、撤銷與驗證。
/// </summary>
public interface IApiTokenService
{
    /// <summary>
    /// 建立一把金鑰；有效金鑰已達上限時不建立。
    /// </summary>
    Task<CreateApiTokenResult> CreateAsync(long userId, string name, CancellationToken cancellationToken = default);

    /// <summary>
    /// 列出使用者尚未撤銷的金鑰。
    /// </summary>
    Task<IReadOnlyList<ApiTokenDto>> ListAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 撤銷使用者的一把金鑰；不存在或不屬於該使用者時回傳 <c>false</c>。
    /// </summary>
    Task<bool> RevokeAsync(long userId, long id, CancellationToken cancellationToken = default);

    /// <summary>
    /// 驗證金鑰明文；有效時回傳使用者身分並更新最後使用時間，無效回傳 <c>null</c>。
    /// </summary>
    Task<ApiTokenIdentityDto?> AuthenticateAsync(string token, CancellationToken cancellationToken = default);
}
