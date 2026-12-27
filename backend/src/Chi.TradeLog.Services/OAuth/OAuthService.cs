using System.Text;
using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.OAuth;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Services.OAuth;

/// <summary>
/// MCP OAuth 授權伺服器的業務邏輯（見 docs/plans/2026-12-keel-mcp-oauth.md）。
/// </summary>
public class OAuthService : IOAuthService
{
    private static readonly TimeSpan TouchInterval = TimeSpan.FromMinutes(5);
    private const int MaxStateLength = 1024;

    private readonly IOAuthRepository _repository;
    private readonly IClientIdMetadataFetcher _fetcher;
    private readonly OAuthOptions _options;
    private readonly TimeProvider _timeProvider;
    private readonly ILogger<OAuthService> _logger;

    /// <summary>
    /// 建立 MCP OAuth Service。
    /// </summary>
    public OAuthService(
        IOAuthRepository repository,
        IClientIdMetadataFetcher fetcher,
        IOptions<OAuthOptions> options,
        TimeProvider timeProvider,
        ILogger<OAuthService> logger)
    {
        _repository = repository;
        _fetcher = fetcher;
        _options = options.Value;
        _timeProvider = timeProvider;
        _logger = logger;
    }

    /// <summary>
    /// 檢查授權請求。client_id 或回呼網址不可信時，錯誤只能顯示在頁面上，不能導回客戶端（防開放轉址）。
    /// </summary>
    public async Task<OAuthAuthorizationPreviewDto> PreviewAsync(
        OAuthAuthorizationRequestInfo request,
        CancellationToken cancellationToken = default)
    {
        if (_options.IsEnabled is false)
        {
            return PageError("temporarily_unavailable", "這個網站尚未啟用 AI 連線登入。");
        }

        if (OAuthClientRules.TryParseTrustedClientId(request.ClientId, _options.TrustedClientHosts, out var clientUri) is false)
        {
            return PageError("invalid_client", "Keel 目前只接受 Claude 的連線請求。");
        }

        if (OAuthClientRules.IsAcceptableRedirectUri(request.RedirectUri) is false)
        {
            return PageError("invalid_request", "回呼網址不合法。");
        }

        var json = await _fetcher.FetchAsync(clientUri, cancellationToken);
        if (json is null)
        {
            return PageError("invalid_client", "暫時讀不到應用程式的身分文件，請稍後再試。");
        }

        var metadata = OAuthClientRules.ParseMetadata(json, request.ClientId!, out var problem);
        if (metadata is null)
        {
            _logger.LogWarning("客戶端身分文件 {ClientId} 不合格：{Problem}", request.ClientId, problem);
            return PageError("invalid_client", "應用程式的身分文件不合格。");
        }

        if (OAuthClientRules.RedirectUriMatches(request.RedirectUri!, metadata.RedirectUris) is false)
        {
            return PageError("invalid_request", "回呼網址不在應用程式登記的清單內。");
        }

        // 以下錯誤可以安全地帶回客戶端（回呼網址已驗證屬於該客戶端）。
        if (request.State is { Length: > MaxStateLength })
        {
            return RedirectError(request, "invalid_request", "state 太長。");
        }

        if (request.ResponseType != "code")
        {
            return RedirectError(request, "unsupported_response_type", "只支援授權碼（code）。");
        }

        if (request.CodeChallengeMethod != PkceHelper.MethodS256 || PkceHelper.IsValidChallenge(request.CodeChallenge) is false)
        {
            return RedirectError(request, "invalid_request", "需要 PKCE（S256）。");
        }

        var scopes = OAuthClientRules.NormalizeScopes(request.Scope);
        if (scopes is null)
        {
            return RedirectError(request, "invalid_scope", "請求了不支援的權限範圍。");
        }

        if (OAuthClientRules.ResourceMatches(request.Resource, _options.Resource) is false)
        {
            return RedirectError(request, "invalid_target", "通行證的對象不是 Keel 的 MCP 網址。");
        }

        var redirectUri = new Uri(request.RedirectUri!);
        return new OAuthAuthorizationPreviewDto
        {
            IsValid = true,
            ClientName = metadata.ClientName,
            ClientHost = clientUri.Host,
            RedirectHost = redirectUri.Host,
            IsLoopbackRedirect = OAuthClientRules.IsLoopback(redirectUri),
            Scopes = scopes,
        };
    }

    /// <summary>
    /// 使用者按下「允許」：重新檢查請求後發出一次性授權碼。
    /// </summary>
    public async Task<OAuthRedirectResultDto> ApproveAsync(
        long userId,
        bool isDemo,
        OAuthAuthorizationRequestInfo request,
        CancellationToken cancellationToken = default)
    {
        var preview = await PreviewAsync(request, cancellationToken);
        if (preview.IsValid is false)
        {
            return new OAuthRedirectResultDto { Preview = preview };
        }

        if (isDemo)
        {
            return new OAuthRedirectResultDto { IsDemoAccount = true, Preview = preview };
        }

        var code = OAuthTokenHelper.Generate(OAuthTokenHelper.CodePrefix);
        var now = _timeProvider.GetUtcNow();
        await _repository.InsertAuthorizationCodeAsync(new OAuthAuthorizationCodeDataModel
        {
            CodeHash = OAuthTokenHelper.Hash(code),
            UserId = userId,
            ClientId = request.ClientId!,
            ClientName = preview.ClientName,
            RedirectUri = request.RedirectUri!,
            CodeChallenge = request.CodeChallenge!,
            Scope = string.Join(' ', preview.Scopes),
            Resource = _options.Resource,
            ExpiresAt = now.AddSeconds(_options.AuthorizationCodeSeconds),
        }, cancellationToken);

        return new OAuthRedirectResultDto
        {
            Succeeded = true,
            Preview = preview,
            RedirectUrl = BuildRedirect(request.RedirectUri!, [("code", code), ("state", request.State)]),
        };
    }

    /// <summary>
    /// 使用者按下「拒絕」：回傳帶 access_denied 的導向網址。
    /// </summary>
    public async Task<OAuthRedirectResultDto> DenyAsync(
        OAuthAuthorizationRequestInfo request,
        CancellationToken cancellationToken = default)
    {
        var preview = await PreviewAsync(request, cancellationToken);
        if (preview.IsValid is false)
        {
            return new OAuthRedirectResultDto { Preview = preview };
        }

        return new OAuthRedirectResultDto
        {
            Succeeded = true,
            Preview = preview,
            RedirectUrl = BuildRedirect(request.RedirectUri!,
                [("error", "access_denied"), ("error_description", "使用者拒絕授權。"), ("state", request.State)]),
        };
    }

    /// <summary>
    /// 換發端點：authorization_code 換第一組通行證，或 refresh_token 輪替。
    /// </summary>
    public Task<OAuthTokenResultDto> ExchangeAsync(OAuthTokenRequestInfo request, CancellationToken cancellationToken = default)
    {
        if (_options.IsEnabled is false)
        {
            return Task.FromResult(TokenError("invalid_request", "這個網站尚未啟用 AI 連線登入。"));
        }

        if (OAuthClientRules.ResourceMatches(request.Resource, _options.Resource) is false)
        {
            return Task.FromResult(TokenError("invalid_target", "通行證的對象不是 Keel 的 MCP 網址。"));
        }

        return request.GrantType switch
        {
            "authorization_code" => ExchangeCodeAsync(request, cancellationToken),
            "refresh_token" => RefreshAsync(request, cancellationToken),
            null or "" => Task.FromResult(TokenError("invalid_request", "缺少 grant_type。")),
            _ => Task.FromResult(TokenError("unsupported_grant_type", "只支援 authorization_code 與 refresh_token。")),
        };
    }

    /// <summary>
    /// 驗證存取通行證。
    /// </summary>
    public async Task<OAuthTokenIdentityDto?> AuthenticateAsync(string accessToken, CancellationToken cancellationToken = default)
    {
        if (_options.IsEnabled is false || OAuthTokenHelper.LooksLike(accessToken, OAuthTokenHelper.AccessTokenPrefix) is false)
        {
            return null;
        }

        var now = _timeProvider.GetUtcNow();
        var identity = await _repository.FindActiveAccessTokenAsync(OAuthTokenHelper.Hash(accessToken), now, cancellationToken);

        // 對象（audience）驗證：只接受發給本站 MCP 網址的通行證。
        if (identity is null || identity.Resource != _options.Resource)
        {
            return null;
        }

        await _repository.TouchGrantAsync(identity.GrantId, now, TouchInterval, cancellationToken);
        return new OAuthTokenIdentityDto
        {
            GrantId = identity.GrantId,
            UserId = identity.UserId,
            Email = identity.Email,
            DisplayName = identity.DisplayName,
            IsDemo = identity.IsDemo,
            Scope = identity.Scope,
        };
    }

    /// <summary>
    /// 列出使用者已連線的 AI 應用程式。
    /// </summary>
    public async Task<IReadOnlyList<OAuthGrantDto>> ListGrantsAsync(long userId, CancellationToken cancellationToken = default)
    {
        var rows = await _repository.ListActiveGrantsAsync(userId, cancellationToken);
        return rows.Select(row => new OAuthGrantDto
        {
            Id = row.Id,
            ClientName = row.ClientName,
            ClientHost = Uri.TryCreate(row.ClientId, UriKind.Absolute, out var uri) ? uri.Host : row.ClientId,
            Scopes = row.Scope.Split(' ', StringSplitOptions.RemoveEmptyEntries),
            CreatedAt = row.CreatedAt,
            LastUsedAt = row.LastUsedAt,
        }).ToList();
    }

    /// <summary>
    /// 中斷使用者的一個連線。
    /// </summary>
    public Task<bool> RevokeGrantAsync(long userId, long grantId, CancellationToken cancellationToken = default)
        => _repository.RevokeGrantAsync(grantId, userId, _timeProvider.GetUtcNow(), cancellationToken);

    private async Task<OAuthTokenResultDto> ExchangeCodeAsync(OAuthTokenRequestInfo request, CancellationToken cancellationToken)
    {
        if (string.IsNullOrEmpty(request.Code) || string.IsNullOrEmpty(request.CodeVerifier) || string.IsNullOrEmpty(request.RedirectUri))
        {
            return TokenError("invalid_request", "缺少 code、code_verifier 或 redirect_uri。");
        }

        var codeHash = OAuthTokenHelper.Hash(request.Code);
        var now = _timeProvider.GetUtcNow();
        var code = await _repository.RedeemAuthorizationCodeAsync(codeHash, now, cancellationToken);
        if (code is null)
        {
            // 用過的授權碼再次出現：可能被攔截，撤銷它換出的整個連線（OAuth 2.1 §4.1.3）。
            var existing = await _repository.FindAuthorizationCodeAsync(codeHash, cancellationToken);
            if (existing is { UsedAt: not null, GrantId: { } reusedGrantId })
            {
                _logger.LogWarning("授權碼被重複使用，撤銷連線 {GrantId}。", reusedGrantId);
                await _repository.RevokeGrantBySystemAsync(reusedGrantId, now, cancellationToken);
            }

            return TokenError("invalid_grant", "授權碼無效、已使用或已過期。");
        }

        if (request.ClientId is not null && request.ClientId != code.ClientId)
        {
            return TokenError("invalid_grant", "授權碼不是發給這個應用程式的。");
        }

        if (request.RedirectUri != code.RedirectUri)
        {
            return TokenError("invalid_grant", "redirect_uri 與授權時不同。");
        }

        if (PkceHelper.Verify(request.CodeVerifier, code.CodeChallenge) is false)
        {
            return TokenError("invalid_grant", "PKCE 驗證失敗。");
        }

        var (accessToken, refreshToken, condition) = NewTokens(now);
        await _repository.CreateGrantWithTokensAsync(code, condition, cancellationToken);
        return TokenSuccess(accessToken, refreshToken, code.Scope);
    }

    private async Task<OAuthTokenResultDto> RefreshAsync(OAuthTokenRequestInfo request, CancellationToken cancellationToken)
    {
        if (OAuthTokenHelper.LooksLike(request.RefreshToken, OAuthTokenHelper.RefreshTokenPrefix) is false)
        {
            return string.IsNullOrEmpty(request.RefreshToken)
                ? TokenError("invalid_request", "缺少 refresh_token。")
                : TokenError("invalid_grant", "換發通行證無效。");
        }

        var refreshHash = OAuthTokenHelper.Hash(request.RefreshToken!);
        var now = _timeProvider.GetUtcNow();
        var (accessToken, refreshToken, condition) = NewTokens(now);
        var identity = await _repository.RotateRefreshTokenAsync(refreshHash, request.ClientId, condition, cancellationToken);
        if (identity is null)
        {
            // 已輪替過的換發通行證再次出現：視為外洩，撤銷整個連線（公開客戶端必須輪替，OAuth 2.1 §4.3.1）。
            if (await _repository.FindRotatedRefreshTokenGrantAsync(refreshHash, cancellationToken) is { } reusedGrantId)
            {
                _logger.LogWarning("換發通行證被重複使用，撤銷連線 {GrantId}。", reusedGrantId);
                await _repository.RevokeGrantBySystemAsync(reusedGrantId, now, cancellationToken);
            }

            return TokenError("invalid_grant", "換發通行證無效、已使用、已過期或連線已中斷。");
        }

        return TokenSuccess(accessToken, refreshToken, identity.Scope);
    }

    private (string AccessToken, string RefreshToken, OAuthTokenIssueCondition Condition) NewTokens(DateTimeOffset now)
    {
        var accessToken = OAuthTokenHelper.Generate(OAuthTokenHelper.AccessTokenPrefix);
        var refreshToken = OAuthTokenHelper.Generate(OAuthTokenHelper.RefreshTokenPrefix);
        return (accessToken, refreshToken, new OAuthTokenIssueCondition
        {
            AccessTokenHash = OAuthTokenHelper.Hash(accessToken),
            AccessExpiresAt = now.AddMinutes(_options.AccessTokenMinutes),
            RefreshTokenHash = OAuthTokenHelper.Hash(refreshToken),
            RefreshExpiresAt = now.AddDays(_options.RefreshTokenDays),
            IssuedAt = now,
        });
    }

    private OAuthTokenResultDto TokenSuccess(string accessToken, string refreshToken, string scope) => new()
    {
        Succeeded = true,
        AccessToken = accessToken,
        RefreshToken = refreshToken,
        ExpiresIn = _options.AccessTokenMinutes * 60,
        Scope = scope,
    };

    private static OAuthTokenResultDto TokenError(string error, string description)
        => new() { Error = error, ErrorDescription = description };

    private static OAuthAuthorizationPreviewDto PageError(string error, string description)
        => new() { Error = error, ErrorDescription = description };

    private OAuthAuthorizationPreviewDto RedirectError(OAuthAuthorizationRequestInfo request, string error, string description) => new()
    {
        Error = error,
        ErrorDescription = description,
        ErrorRedirectUrl = BuildRedirect(request.RedirectUri!,
            [("error", error), ("error_description", description), ("state", request.State)]),
    };

    /// <summary>
    /// 在回呼網址後附上參數，並一律帶 iss（RFC 9207，讓客戶端確認回應來自 Keel）。
    /// </summary>
    private string BuildRedirect(string redirectUri, IEnumerable<(string Key, string? Value)> parameters)
    {
        var builder = new StringBuilder(redirectUri);
        var separator = redirectUri.Contains('?') ? '&' : '?';
        foreach (var (key, value) in parameters.Append(("iss", _options.NormalizedIssuer)))
        {
            if (value is null)
            {
                continue;
            }

            builder.Append(separator).Append(key).Append('=').Append(Uri.EscapeDataString(value));
            separator = '&';
        }

        return builder.ToString();
    }
}
