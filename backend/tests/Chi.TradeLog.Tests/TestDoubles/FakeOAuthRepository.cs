using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.OAuth;

namespace Chi.TradeLog.Tests.TestDoubles;

/// <summary>
/// 記憶體版 OAuth Repository：照真實 SQL 的語意實作（一次性兌換、輪替、撤銷連帶失效）。
/// </summary>
public class FakeOAuthRepository : IOAuthRepository
{
    private readonly object _gate = new();
    private long _nextGrantId = 1;

    /// <summary>
    /// 使用者資料（ID → email、名稱、是否示範帳號）。
    /// </summary>
    public Dictionary<long, (string Email, string Name, bool IsDemo)> Users { get; } = new();

    /// <summary>
    /// 授權碼，以雜湊為鍵。
    /// </summary>
    public Dictionary<string, OAuthAuthorizationCodeDataModel> Codes { get; } = new();

    /// <summary>
    /// 連線，以 ID 為鍵。
    /// </summary>
    public Dictionary<long, (OAuthGrantDataModel Grant, string Resource, DateTimeOffset? RevokedAt)> Grants { get; } = new();

    /// <summary>
    /// 通行證，以雜湊為鍵。
    /// </summary>
    public Dictionary<string, (long GrantId, string Kind, DateTimeOffset ExpiresAt, DateTimeOffset? RotatedAt)> Tokens { get; } = new();

    /// <summary>
    /// 新增授權碼。
    /// </summary>
    public Task InsertAuthorizationCodeAsync(OAuthAuthorizationCodeDataModel code, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            Codes[code.CodeHash] = Clone(code);
        }

        return Task.CompletedTask;
    }

    /// <summary>
    /// 一次性兌換授權碼。
    /// </summary>
    public Task<OAuthAuthorizationCodeDataModel?> RedeemAuthorizationCodeAsync(string codeHash, DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            if (Codes.TryGetValue(codeHash, out var code) is false || code.UsedAt is not null || code.ExpiresAt <= now)
            {
                return Task.FromResult<OAuthAuthorizationCodeDataModel?>(null);
            }

            code.UsedAt = now;
            return Task.FromResult<OAuthAuthorizationCodeDataModel?>(Clone(code));
        }
    }

    /// <summary>
    /// 找出授權碼。
    /// </summary>
    public Task<OAuthAuthorizationCodeDataModel?> FindAuthorizationCodeAsync(string codeHash, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            return Task.FromResult(Codes.TryGetValue(codeHash, out var code) ? Clone(code) : null);
        }
    }

    /// <summary>
    /// 建立連線並發放第一組通行證。
    /// </summary>
    public Task<long> CreateGrantWithTokensAsync(OAuthAuthorizationCodeDataModel code, OAuthTokenIssueCondition tokens, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            var grantId = _nextGrantId++;
            Grants[grantId] = (new OAuthGrantDataModel
            {
                Id = grantId,
                UserId = code.UserId,
                ClientId = code.ClientId,
                ClientName = code.ClientName,
                Scope = code.Scope,
                CreatedAt = tokens.IssuedAt,
            }, code.Resource, null);
            Codes[code.CodeHash].GrantId = grantId;
            AddTokens(grantId, tokens);
            return Task.FromResult(grantId);
        }
    }

    /// <summary>
    /// 輪替換發通行證。
    /// </summary>
    public Task<OAuthTokenIdentityDataModel?> RotateRefreshTokenAsync(
        string refreshTokenHash,
        string? clientId,
        OAuthTokenIssueCondition tokens,
        CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            if (Tokens.TryGetValue(refreshTokenHash, out var token) is false
                || token.Kind != "refresh"
                || token.RotatedAt is not null
                || token.ExpiresAt <= tokens.IssuedAt
                || Grants[token.GrantId].RevokedAt is not null
                || (clientId is not null && Grants[token.GrantId].Grant.ClientId != clientId))
            {
                return Task.FromResult<OAuthTokenIdentityDataModel?>(null);
            }

            Tokens[refreshTokenHash] = token with { RotatedAt = tokens.IssuedAt };
            AddTokens(token.GrantId, tokens);
            return Task.FromResult<OAuthTokenIdentityDataModel?>(Identity(token.GrantId));
        }
    }

    /// <summary>
    /// 找出已輪替過的換發通行證所屬連線。
    /// </summary>
    public Task<long?> FindRotatedRefreshTokenGrantAsync(string refreshTokenHash, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            return Task.FromResult(Tokens.TryGetValue(refreshTokenHash, out var token) && token.Kind == "refresh" && token.RotatedAt is not null
                ? token.GrantId
                : (long?)null);
        }
    }

    /// <summary>
    /// 找出有效的存取通行證。
    /// </summary>
    public Task<OAuthTokenIdentityDataModel?> FindActiveAccessTokenAsync(string accessTokenHash, DateTimeOffset now, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            if (Tokens.TryGetValue(accessTokenHash, out var token) is false
                || token.Kind != "access"
                || token.ExpiresAt <= now
                || Grants[token.GrantId].RevokedAt is not null)
            {
                return Task.FromResult<OAuthTokenIdentityDataModel?>(null);
            }

            return Task.FromResult<OAuthTokenIdentityDataModel?>(Identity(token.GrantId));
        }
    }

    /// <summary>
    /// 更新連線最後使用時間。
    /// </summary>
    public Task TouchGrantAsync(long grantId, DateTimeOffset usedAt, TimeSpan minInterval, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            var grant = Grants[grantId].Grant;
            if (grant.LastUsedAt is null || grant.LastUsedAt < usedAt - minInterval)
            {
                grant.LastUsedAt = usedAt;
            }
        }

        return Task.CompletedTask;
    }

    /// <summary>
    /// 列出有效連線。
    /// </summary>
    public Task<IReadOnlyList<OAuthGrantDataModel>> ListActiveGrantsAsync(long userId, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            IReadOnlyList<OAuthGrantDataModel> rows = Grants.Values
                .Where(entry => entry.Grant.UserId == userId && entry.RevokedAt is null)
                .Select(entry => entry.Grant)
                .OrderByDescending(grant => grant.CreatedAt)
                .ThenByDescending(grant => grant.Id)
                .ToList();
            return Task.FromResult(rows);
        }
    }

    /// <summary>
    /// 使用者中斷連線。
    /// </summary>
    public Task<bool> RevokeGrantAsync(long grantId, long userId, DateTimeOffset revokedAt, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            if (Grants.TryGetValue(grantId, out var entry) is false || entry.Grant.UserId != userId || entry.RevokedAt is not null)
            {
                return Task.FromResult(false);
            }

            Grants[grantId] = entry with { RevokedAt = revokedAt };
            return Task.FromResult(true);
        }
    }

    /// <summary>
    /// 系統撤銷連線。
    /// </summary>
    public Task RevokeGrantBySystemAsync(long grantId, DateTimeOffset revokedAt, CancellationToken cancellationToken = default)
    {
        lock (_gate)
        {
            if (Grants.TryGetValue(grantId, out var entry) && entry.RevokedAt is null)
            {
                Grants[grantId] = entry with { RevokedAt = revokedAt };
            }
        }

        return Task.CompletedTask;
    }

    /// <summary>
    /// 連線是否已撤銷。
    /// </summary>
    public bool IsRevoked(long grantId)
    {
        lock (_gate)
        {
            return Grants[grantId].RevokedAt is not null;
        }
    }

    private void AddTokens(long grantId, OAuthTokenIssueCondition tokens)
    {
        Tokens[tokens.AccessTokenHash] = (grantId, "access", tokens.AccessExpiresAt, null);
        Tokens[tokens.RefreshTokenHash] = (grantId, "refresh", tokens.RefreshExpiresAt, null);
    }

    private OAuthTokenIdentityDataModel Identity(long grantId)
    {
        var (grant, resource, _) = Grants[grantId];
        (string Email, string Name, bool IsDemo) user = Users.TryGetValue(grant.UserId, out var found) ? found : ($"user{grant.UserId}@keel.test", "User", false);
        return new OAuthTokenIdentityDataModel
        {
            GrantId = grantId,
            UserId = grant.UserId,
            Email = user.Email,
            DisplayName = user.Name,
            IsDemo = user.IsDemo,
            ClientId = grant.ClientId,
            Scope = grant.Scope,
            Resource = resource,
            LastUsedAt = grant.LastUsedAt,
        };
    }

    private static OAuthAuthorizationCodeDataModel Clone(OAuthAuthorizationCodeDataModel code) => new()
    {
        CodeHash = code.CodeHash,
        UserId = code.UserId,
        ClientId = code.ClientId,
        ClientName = code.ClientName,
        RedirectUri = code.RedirectUri,
        CodeChallenge = code.CodeChallenge,
        Scope = code.Scope,
        Resource = code.Resource,
        ExpiresAt = code.ExpiresAt,
        UsedAt = code.UsedAt,
        GrantId = code.GrantId,
    };
}
