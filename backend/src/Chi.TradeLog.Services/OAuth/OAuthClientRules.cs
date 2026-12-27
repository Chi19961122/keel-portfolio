using System.Net;
using System.Text.Json;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Models.Dtos;

namespace Chi.TradeLog.Services.OAuth;

/// <summary>
/// MCP OAuth 的客戶端、回呼網址、權限範圍與對象檢查（純函式）。
/// 依 MCP 授權規格 2026-07-28 與 Client ID Metadata Document 草案（見 docs/plans/2026-12-keel-mcp-oauth.md）。
/// </summary>
public static class OAuthClientRules
{
    /// <summary>
    /// 客戶端身分文件的大小上限。
    /// </summary>
    public const int MaxMetadataBytes = 64 * 1024;

    /// <summary>
    /// client_id 是否為信任網域上的 HTTPS 身分文件網址：https、預設埠、有路徑、無帳密與片段、主機在信任清單內。
    /// </summary>
    public static bool TryParseTrustedClientId(string? clientId, IEnumerable<string> trustedHosts, out Uri uri)
    {
        uri = null!;
        if (string.IsNullOrWhiteSpace(clientId)
            || clientId.Length > 512
            || Uri.TryCreate(clientId, UriKind.Absolute, out var parsed) is false)
        {
            return false;
        }

        if (parsed.Scheme != Uri.UriSchemeHttps
            || parsed.IsDefaultPort is false
            || string.IsNullOrEmpty(parsed.UserInfo) is false
            || string.IsNullOrEmpty(parsed.Fragment) is false
            || parsed.AbsolutePath is "" or "/"
            || parsed.HostNameType != UriHostNameType.Dns)
        {
            return false;
        }

        var host = parsed.IdnHost;
        if (trustedHosts.Any(trusted => string.Equals(trusted, host, StringComparison.OrdinalIgnoreCase)) is false)
        {
            return false;
        }

        uri = parsed;
        return true;
    }

    /// <summary>
    /// 回呼網址是否可以接受：HTTPS，或本機迴路（localhost、127.0.0.1、[::1]）的 http；不得帶片段。
    /// </summary>
    public static bool IsAcceptableRedirectUri(string? redirectUri)
    {
        if (string.IsNullOrWhiteSpace(redirectUri)
            || redirectUri.Length > 2048
            || Uri.TryCreate(redirectUri, UriKind.Absolute, out var uri) is false
            || string.IsNullOrEmpty(uri.Fragment) is false
            || string.IsNullOrEmpty(uri.UserInfo) is false)
        {
            return false;
        }

        return uri.Scheme == Uri.UriSchemeHttps || (uri.Scheme == Uri.UriSchemeHttp && IsLoopback(uri));
    }

    /// <summary>
    /// 回呼網址是否為本機迴路。
    /// </summary>
    public static bool IsLoopback(Uri uri)
        => string.Equals(uri.Host, "localhost", StringComparison.OrdinalIgnoreCase)
           || (IPAddress.TryParse(uri.Host.Trim('[', ']'), out var address) && IPAddress.IsLoopback(address));

    /// <summary>
    /// 請求的回呼網址是否在身分文件允許的清單內：完全相同才算；本機迴路例外，只忽略埠號
    /// （RFC 8252 §7.3；Claude Code 每次用不同的埠）。
    /// </summary>
    public static bool RedirectUriMatches(string requested, IEnumerable<string> registered)
    {
        if (Uri.TryCreate(requested, UriKind.Absolute, out var requestedUri) is false)
        {
            return false;
        }

        foreach (var candidate in registered)
        {
            if (string.Equals(candidate, requested, StringComparison.Ordinal))
            {
                return true;
            }

            if (Uri.TryCreate(candidate, UriKind.Absolute, out var candidateUri)
                && candidateUri.Scheme == Uri.UriSchemeHttp
                && requestedUri.Scheme == Uri.UriSchemeHttp
                && IsLoopback(candidateUri)
                && string.Equals(candidateUri.Host, requestedUri.Host, StringComparison.OrdinalIgnoreCase)
                && string.Equals(candidateUri.PathAndQuery, requestedUri.PathAndQuery, StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>
    /// 解析並驗證客戶端身分文件。不合格時回傳 <c>null</c> 與原因。
    /// </summary>
    public static OAuthClientMetadataDto? ParseMetadata(string json, string expectedClientId, out string? problem)
    {
        problem = null;
        try
        {
            using var document = JsonDocument.Parse(json);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                problem = "身分文件不是 JSON 物件。";
                return null;
            }

            if (ReadString(root, "client_id") != expectedClientId)
            {
                problem = "身分文件的 client_id 與網址不符。";
                return null;
            }

            var name = ReadString(root, "client_name")?.Trim();
            if (string.IsNullOrEmpty(name))
            {
                problem = "身分文件缺少 client_name。";
                return null;
            }

            if (root.TryGetProperty("redirect_uris", out var redirects) is false || redirects.ValueKind != JsonValueKind.Array)
            {
                problem = "身分文件缺少 redirect_uris。";
                return null;
            }

            var redirectUris = redirects.EnumerateArray()
                .Where(item => item.ValueKind == JsonValueKind.String)
                .Select(item => item.GetString()!)
                .Where(IsAcceptableRedirectUri)
                .ToList();
            if (redirectUris.Count == 0)
            {
                problem = "身分文件沒有可接受的回呼網址。";
                return null;
            }

            // 只支援公開客戶端：宣告了其他驗證方式（例如 private_key_jwt）就不接受。
            var authMethod = ReadString(root, "token_endpoint_auth_method");
            if (authMethod is not null && authMethod != "none")
            {
                problem = "只支援 token_endpoint_auth_method 為 none 的客戶端。";
                return null;
            }

            return new OAuthClientMetadataDto
            {
                ClientId = expectedClientId,
                ClientName = name.Length > 128 ? name[..128] : name,
                RedirectUris = redirectUris,
            };
        }
        catch (JsonException)
        {
            problem = "身分文件不是合法的 JSON。";
            return null;
        }
    }

    /// <summary>
    /// 整理請求的權限範圍：未帶時給全部；忽略 offline_access（一律發換發通行證）；出現不支援的範圍回傳 <c>null</c>。
    /// </summary>
    public static IReadOnlyList<string>? NormalizeScopes(string? requested)
    {
        var parts = (requested ?? string.Empty)
            .Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(scope => scope != "offline_access")
            .Distinct(StringComparer.Ordinal)
            .ToList();

        if (parts.Count == 0)
        {
            return OAuthScopes.All;
        }

        return parts.All(scope => OAuthScopes.All.Contains(scope))
            ? OAuthScopes.All.Where(parts.Contains).ToList()
            : null;
    }

    /// <summary>
    /// 請求的對象是否就是本站的 MCP 網址（scheme 與主機不分大小寫、忽略結尾斜線）。未帶時視為本站。
    /// </summary>
    public static bool ResourceMatches(string? requested, string expected)
    {
        if (string.IsNullOrWhiteSpace(requested))
        {
            return true;
        }

        if (Uri.TryCreate(requested, UriKind.Absolute, out var requestedUri) is false
            || string.IsNullOrEmpty(requestedUri.Fragment) is false
            || Uri.TryCreate(expected, UriKind.Absolute, out var expectedUri) is false)
        {
            return false;
        }

        return string.Equals(requestedUri.Scheme, expectedUri.Scheme, StringComparison.OrdinalIgnoreCase)
               && string.Equals(requestedUri.Host, expectedUri.Host, StringComparison.OrdinalIgnoreCase)
               && requestedUri.Port == expectedUri.Port
               && string.Equals(requestedUri.AbsolutePath.TrimEnd('/'), expectedUri.AbsolutePath.TrimEnd('/'), StringComparison.Ordinal)
               && string.IsNullOrEmpty(requestedUri.Query);
    }

    private static string? ReadString(JsonElement root, string name)
        => root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
}
