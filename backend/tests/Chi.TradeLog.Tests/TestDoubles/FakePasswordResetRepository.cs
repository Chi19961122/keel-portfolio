using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.PasswordReset;

namespace Chi.TradeLog.Tests.TestDoubles;

/// <summary>
/// 記憶體版的 <see cref="IPasswordResetRepository"/> 測試替身。
/// 以內部清單模擬 <c>password_reset_tokens</c> 資料表，忠實反映狀態機，
/// 讓 Service 測試可跨「申請 → 發放 → 重設」完整流程斷言。
/// </summary>
public class FakePasswordResetRepository : IPasswordResetRepository
{
    private long _nextId = 1;

    /// <summary>
    /// 目前所有申請列（測試可直接檢視）。
    /// </summary>
    public List<PasswordResetTokenDataModel> Rows { get; } = [];

    /// <summary>
    /// 可選的使用者資料（user_id → email／displayName），供 <see cref="ListPendingAsync"/> join 用。
    /// </summary>
    public Dictionary<long, (string Email, string DisplayName)> Users { get; } = [];

    /// <summary>
    /// 取得指定使用者尚待處理的申請（token_hash 為 null 且未使用）；無則回傳 <c>null</c>。
    /// </summary>
    public Task<PasswordResetTokenDataModel?> GetPendingByUserAsync(long userId, CancellationToken cancellationToken = default)
        => Task.FromResult(Rows
            .Where(r => r.UserId == userId && r.TokenHash is null && r.UsedAt is null)
            .OrderBy(r => r.RequestedAt)
            .FirstOrDefault());

    /// <summary>
    /// 新增一筆待處理申請（token_hash 為 null）。
    /// </summary>
    public Task InsertRequestAsync(long userId, DateTimeOffset requestedAt, CancellationToken cancellationToken = default)
    {
        Rows.Add(new PasswordResetTokenDataModel
        {
            Id = _nextId++,
            UserId = userId,
            TokenHash = null,
            RequestedAt = requestedAt,
        });
        return Task.CompletedTask;
    }

    /// <summary>
    /// 列出所有待處理申請（token_hash 為 null 且未使用）。
    /// </summary>
    public Task<IReadOnlyList<PasswordResetRequestDataModel>> ListPendingAsync(CancellationToken cancellationToken = default)
    {
        var list = Rows
            .Where(r => r.TokenHash is null && r.UsedAt is null)
            .OrderBy(r => r.RequestedAt)
            .Select(r =>
            {
                Users.TryGetValue(r.UserId, out var u);
                return new PasswordResetRequestDataModel
                {
                    UserId = r.UserId,
                    Email = u.Email ?? string.Empty,
                    DisplayName = u.DisplayName ?? string.Empty,
                    RequestedAt = r.RequestedAt,
                };
            })
            .ToList();
        return Task.FromResult<IReadOnlyList<PasswordResetRequestDataModel>>(list);
    }

    /// <summary>
    /// 將既有待處理申請補上 token（發放）。
    /// </summary>
    public Task IssueAsync(
        long id, string tokenHash, DateTimeOffset issuedAt, DateTimeOffset expiresAt,
        CancellationToken cancellationToken = default)
    {
        var row = Rows.Single(r => r.Id == id);
        row.TokenHash = tokenHash;
        row.IssuedAt = issuedAt;
        row.ExpiresAt = expiresAt;
        return Task.CompletedTask;
    }

    /// <summary>
    /// 直接新增一筆已發放的申請。
    /// </summary>
    public Task InsertIssuedAsync(
        long userId, DateTimeOffset requestedAt, string tokenHash, DateTimeOffset issuedAt, DateTimeOffset expiresAt,
        CancellationToken cancellationToken = default)
    {
        Rows.Add(new PasswordResetTokenDataModel
        {
            Id = _nextId++,
            UserId = userId,
            TokenHash = tokenHash,
            RequestedAt = requestedAt,
            IssuedAt = issuedAt,
            ExpiresAt = expiresAt,
        });
        return Task.CompletedTask;
    }

    /// <summary>
    /// 依 token 雜湊取得申請；找不到時回傳 <c>null</c>（不會命中 token_hash 為 null 的待處理列）。
    /// </summary>
    public Task<PasswordResetTokenDataModel?> GetByTokenHashAsync(string tokenHash, CancellationToken cancellationToken = default)
        => Task.FromResult(Rows.FirstOrDefault(r => r.TokenHash == tokenHash));

    /// <summary>
    /// 標記指定申請為已使用。
    /// </summary>
    public Task MarkUsedAsync(long id, DateTimeOffset usedAt, CancellationToken cancellationToken = default)
    {
        Rows.Single(r => r.Id == id).UsedAt = usedAt;
        return Task.CompletedTask;
    }
}
