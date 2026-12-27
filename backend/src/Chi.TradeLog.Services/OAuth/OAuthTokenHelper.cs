using System.Security.Cryptography;
using System.Text;

namespace Chi.TradeLog.Services.OAuth;

/// <summary>
/// MCP OAuth 授權碼與通行證的產生與雜湊。明文只在發放當下出現，資料庫只存 SHA-256。
/// </summary>
public static class OAuthTokenHelper
{
    /// <summary>
    /// 授權碼前綴。
    /// </summary>
    public const string CodePrefix = "keel_oac_";

    /// <summary>
    /// 存取通行證前綴（驗證分流靠它認出 OAuth 身分）。
    /// </summary>
    public const string AccessTokenPrefix = "keel_oat_";

    /// <summary>
    /// 換發通行證前綴。
    /// </summary>
    public const string RefreshTokenPrefix = "keel_ort_";

    private const int RandomByteLength = 32;

    /// <summary>
    /// 產生帶指定前綴的隨機字串（32 bytes 密碼學亂數，URL-safe base64）。
    /// </summary>
    public static string Generate(string prefix)
    {
        var bytes = RandomNumberGenerator.GetBytes(RandomByteLength);
        return prefix + Base64Url(bytes);
    }

    /// <summary>
    /// 是否看起來是指定前綴的值（只看格式，不查資料庫）。
    /// </summary>
    public static bool LooksLike(string? value, string prefix)
        => value is not null
           && value.StartsWith(prefix, StringComparison.Ordinal)
           && value.Length is > 20 and <= 128;

    /// <summary>
    /// 計算 SHA-256 雜湊（小寫 hex）。
    /// </summary>
    public static string Hash(string value)
        => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));

    /// <summary>
    /// URL-safe base64、不補等號（RFC 4648 §5）。
    /// </summary>
    public static string Base64Url(byte[] bytes)
        => Convert.ToBase64String(bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=');
}
