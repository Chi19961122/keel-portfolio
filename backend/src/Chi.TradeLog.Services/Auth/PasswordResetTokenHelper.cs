using System.Security.Cryptography;
using System.Text;

namespace Chi.TradeLog.Services.Auth;

/// <summary>
/// 密碼重設 token 的產生與雜湊工具。
/// 明文 token 以 <see cref="RandomNumberGenerator"/> 產 32 bytes 密碼學亂數、URL-safe base64 編碼；
/// DB 只存其 SHA-256（hex）。明文僅於 admin 產生連結的回應出現一次，不落庫、不進 log。
/// </summary>
public static class PasswordResetTokenHelper
{
    /// <summary>
    /// 明文 token 的位元組數（32 bytes = 256 bits 熵，無法被暴力猜測）。
    /// </summary>
    private const int TokenByteLength = 32;

    /// <summary>
    /// 產生一個新的明文重設 token（URL-safe base64、無 padding，可直接放入連結 query）。
    /// </summary>
    public static string GenerateToken()
    {
        var bytes = RandomNumberGenerator.GetBytes(TokenByteLength);
        return ToUrlSafeBase64(bytes);
    }

    /// <summary>
    /// 計算明文 token 的 SHA-256 雜湊（小寫 hex 字串），供比對與儲存。
    /// 同一輸入必得同一雜湊；雜湊不可逆推回明文。
    /// </summary>
    public static string Hash(string token)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(token));
        return Convert.ToHexStringLower(bytes);
    }

    /// <summary>
    /// 將位元組轉為 URL-safe base64（'+'→'-'、'/'→'_'、移除尾端 '='）。
    /// </summary>
    private static string ToUrlSafeBase64(byte[] bytes)
        => Convert.ToBase64String(bytes)
            .Replace('+', '-')
            .Replace('/', '_')
            .TrimEnd('=');
}
