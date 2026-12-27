using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Repositories.ApiTokens;
using Chi.TradeLog.Services.Mapping;

namespace Chi.TradeLog.Services.ApiTokens;

/// <summary>
/// 個人存取金鑰業務邏輯實作。
/// </summary>
public class ApiTokenService : IApiTokenService
{
    /// <summary>
    /// 每位使用者最多同時保有的有效金鑰數量。
    /// </summary>
    public const int MaxActiveTokens = 10;

    /// <summary>
    /// 最後使用時間的最短更新間隔。
    /// </summary>
    private static readonly TimeSpan TouchInterval = TimeSpan.FromMinutes(5);

    private readonly IApiTokenRepository _repository;
    private readonly TimeProvider _timeProvider;

    /// <summary>
    /// 建立個人存取金鑰 Service。
    /// </summary>
    public ApiTokenService(IApiTokenRepository repository, TimeProvider timeProvider)
    {
        _repository = repository;
        _timeProvider = timeProvider;
    }

    /// <summary>
    /// 建立一把金鑰；有效金鑰已達上限時不建立。明文只放在回傳結果，不落庫。
    /// </summary>
    public async Task<CreateApiTokenResult> CreateAsync(long userId, string name, CancellationToken cancellationToken = default)
    {
        var activeCount = await _repository.CountActiveAsync(userId, cancellationToken);
        if (activeCount >= MaxActiveTokens)
        {
            return new CreateApiTokenResult { Outcome = CreateApiTokenOutcome.LimitReached };
        }

        var plainText = ApiTokenHelper.GenerateToken();
        var row = await _repository.InsertAsync(
            userId,
            name.Trim(),
            ApiTokenHelper.Hash(plainText),
            ApiTokenHelper.DisplayPrefix(plainText),
            cancellationToken);

        return new CreateApiTokenResult
        {
            Outcome = CreateApiTokenOutcome.Created,
            Token = ServiceMapper.ToDto(row),
            PlainText = plainText,
        };
    }

    /// <summary>
    /// 列出使用者尚未撤銷的金鑰。
    /// </summary>
    public async Task<IReadOnlyList<ApiTokenDto>> ListAsync(long userId, CancellationToken cancellationToken = default)
    {
        var rows = await _repository.ListActiveAsync(userId, cancellationToken);
        return rows.Select(ServiceMapper.ToDto).ToArray();
    }

    /// <summary>
    /// 撤銷使用者的一把金鑰。
    /// </summary>
    public Task<bool> RevokeAsync(long userId, long id, CancellationToken cancellationToken = default)
        => _repository.RevokeAsync(id, userId, _timeProvider.GetUtcNow(), cancellationToken);

    /// <summary>
    /// 驗證金鑰明文；形狀不符直接拒絕（不查資料庫），有效時更新最後使用時間。
    /// </summary>
    public async Task<ApiTokenIdentityDto?> AuthenticateAsync(string token, CancellationToken cancellationToken = default)
    {
        if (ApiTokenHelper.LooksLikeToken(token) is false)
        {
            return null;
        }

        var identity = await _repository.FindActiveByHashAsync(ApiTokenHelper.Hash(token), cancellationToken);
        if (identity is null)
        {
            return null;
        }

        await _repository.TouchLastUsedAsync(identity.TokenId, _timeProvider.GetUtcNow(), TouchInterval, cancellationToken);
        return ServiceMapper.ToDto(identity);
    }
}
