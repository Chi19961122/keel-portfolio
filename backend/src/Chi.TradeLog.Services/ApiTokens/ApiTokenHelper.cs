using System.Security.Cryptography;
using System.Text;

namespace Chi.TradeLog.Services.ApiTokens;

/// <summary>
/// 個人存取金鑰的產生與雜湊工具。
/// 明文為固定前綴 <see cref="Prefix"/> 加 32 bytes 密碼學亂數（URL-safe base64）；DB 只存 SHA-256（hex）。
/// 固定前綴讓驗證層不必查資料庫就能分辨「這是金鑰還是 JWT」，也方便秘密掃描工具辨識外洩。
/// </summary>
public static class ApiTokenHelper
{
    /// <summary>
    /// 金鑰固定前綴。
    /// </summary>
    public const string Prefix = "keel_pat_";

    /// <summary>
    /// 亂數部分的位元組數（256 bits 熵）。
    /// </summary>
    private const int RandomByteLength = 32;

    /// <summary>
    /// 顯示用前綴的長度（固定前綴之後再多 4 個字元）。
    /// </summary>
    private const int DisplayPrefixLength = 13;

    /// <summary>
    /// 產生一把新的金鑰明文。
    /// </summary>
    public static string GenerateToken()
    {
        var bytes = RandomNumberGenerator.GetBytes(RandomByteLength);
        var random = Convert.ToBase64String(bytes).Replace('+', '-').Replace('/', '_').TrimEnd('=');
        return Prefix + random;
    }

    /// <summary>
    /// 判斷字串的形狀是否像金鑰（只看前綴與長度，不代表有效）。
    /// </summary>
    public static bool LooksLikeToken(string? value)
        => value is not null
           && value.StartsWith(Prefix, StringComparison.Ordinal)
           && value.Length is > 20 and <= 128;

    /// <summary>
    /// 計算金鑰明文的 SHA-256 雜湊（小寫 hex）。
    /// </summary>
    public static string Hash(string token)
        => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    /// <summary>
    /// 取金鑰開頭幾個字元供畫面辨認。
    /// </summary>
    public static string DisplayPrefix(string token)
        => token.Length <= DisplayPrefixLength ? token : token[..DisplayPrefixLength];
}
