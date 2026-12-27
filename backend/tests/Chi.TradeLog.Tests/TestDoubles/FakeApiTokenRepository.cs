using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.ApiTokens;

namespace Chi.TradeLog.Tests.TestDoubles;

/// <summary>
/// 記憶體版個人存取金鑰 Repository，模擬 <c>api_tokens</c> 與 <c>users</c> 的 join。
/// </summary>
public class FakeApiTokenRepository : IApiTokenRepository
{
    private long _nextId = 1;

    /// <summary>
    /// 已存的金鑰列（含雜湊與撤銷時間）。
    /// </summary>
    public List<(ApiTokenDataModel Row, string Hash, DateTimeOffset? RevokedAt)> Rows { get; } = [];

    /// <summary>
    /// 使用者資料：userId → (email, 顯示名稱, 是否示範帳號)。
    /// </summary>
    public Dictionary<long, (string Email, string DisplayName, bool IsDemo)> Users { get; } = [];

    /// <summary>
    /// 呼叫 <see cref="TouchLastUsedAsync"/> 的次數。
    /// </summary>
    public int TouchCount { get; private set; }

    /// <summary>
    /// 新增一把金鑰。
    /// </summary>
    public Task<ApiTokenDataModel> InsertAsync(long userId, string name, string tokenHash, string tokenPrefix, CancellationToken cancellationToken = default)
    {
        var row = new ApiTokenDataModel
        {
            Id = _nextId++,
            UserId = userId,
            Name = name,
            TokenPrefix = tokenPrefix,
            CreatedAt = DateTimeOffset.UnixEpoch.AddDays(_nextId),
        };
        Rows.Add((row, tokenHash, null));
        return Task.FromResult(row);
    }

    /// <summary>
    /// 列出未撤銷的金鑰。
    /// </summary>
    public Task<IReadOnlyList<ApiTokenDataModel>> ListActiveAsync(long userId, CancellationToken cancellationToken = default)
        => Task.FromResult<IReadOnlyList<ApiTokenDataModel>>(Rows
            .Where(entry => entry.Row.UserId == userId && entry.RevokedAt is null)
            .OrderByDescending(entry => entry.Row.CreatedAt)
            .Select(entry => entry.Row)
            .ToList());

    /// <summary>
    /// 計算未撤銷的金鑰數。
    /// </summary>
    public Task<int> CountActiveAsync(long userId, CancellationToken cancellationToken = default)
        => Task.FromResult(Rows.Count(entry => entry.Row.UserId == userId && entry.RevokedAt is null));

    /// <summary>
    /// 撤銷金鑰。
    /// </summary>
    public Task<bool> RevokeAsync(long id, long userId, DateTimeOffset revokedAt, CancellationToken cancellationToken = default)
    {
        var index = Rows.FindIndex(entry => entry.Row.Id == id && entry.Row.UserId == userId && entry.RevokedAt is null);
        if (index < 0)
        {
            return Task.FromResult(false);
        }

        Rows[index] = (Rows[index].Row, Rows[index].Hash, revokedAt);
        return Task.FromResult(true);
    }

    /// <summary>
    /// 以雜湊找未撤銷的金鑰與使用者。
    /// </summary>
    public Task<ApiTokenIdentityDataModel?> FindActiveByHashAsync(string tokenHash, CancellationToken cancellationToken = default)
    {
        var match = Rows.FirstOrDefault(entry => entry.Hash == tokenHash && entry.RevokedAt is null);
        if (match.Row is null || Users.TryGetValue(match.Row.UserId, out var user) is false)
        {
            return Task.FromResult<ApiTokenIdentityDataModel?>(null);
        }

        return Task.FromResult<ApiTokenIdentityDataModel?>(new ApiTokenIdentityDataModel
        {
            TokenId = match.Row.Id,
            UserId = match.Row.UserId,
            Email = user.Email,
            DisplayName = user.DisplayName,
            IsDemo = user.IsDemo,
            LastUsedAt = match.Row.LastUsedAt,
        });
    }

    /// <summary>
    /// 記錄更新最後使用時間的呼叫。
    /// </summary>
    public Task TouchLastUsedAsync(long id, DateTimeOffset usedAt, TimeSpan minInterval, CancellationToken cancellationToken = default)
    {
        TouchCount++;
        return Task.CompletedTask;
    }
}
