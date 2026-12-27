using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace Chi.TradeLog.Services.AiWrites;

/// <summary>
/// AI 修改既有資料的確認碼：第一次呼叫只回差異與確認碼，使用者同意後帶確認碼再呼叫才寫入。
/// 確認碼以伺服器金鑰做 HMAC，綁定「誰、改哪一筆、目前內容、提議內容」與發出時間：
/// 內容在兩次呼叫之間被改過、提議內容不同、或超過 <see cref="Lifetime"/>，確認碼就失效，必須重新預覽。
/// 無狀態：不存資料庫；伺服器重啟後仍可驗證（金鑰固定）。
/// </summary>
public static class ConfirmationToken
{
    /// <summary>
    /// 確認碼有效時間。
    /// </summary>
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(30);

    /// <summary>
    /// 產生確認碼，格式 <c>{發出時間（Unix 分鐘）}.{HMAC}</c>。
    /// </summary>
    public static string Create(byte[] key, string fingerprint, DateTimeOffset now)
    {
        var minutes = now.ToUnixTimeSeconds() / 60;
        return minutes.ToString(CultureInfo.InvariantCulture) + "." + Sign(key, fingerprint, minutes);
    }

    /// <summary>
    /// 驗證確認碼是否由本伺服器針對同一份指紋發出、且未過期（也拒絕未來時間）。
    /// </summary>
    public static bool Verify(byte[] key, string? token, string fingerprint, DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return false;
        }

        var parts = token.Trim().Split('.');
        if (parts.Length != 2 || long.TryParse(parts[0], NumberStyles.None, CultureInfo.InvariantCulture, out var minutes) is false)
        {
            return false;
        }

        var age = TimeSpan.FromMinutes(now.ToUnixTimeSeconds() / 60 - minutes);
        if (age < TimeSpan.Zero || age > Lifetime)
        {
            return false;
        }

        var expected = Encoding.ASCII.GetBytes(Sign(key, fingerprint, minutes));
        return CryptographicOperations.FixedTimeEquals(expected, Encoding.ASCII.GetBytes(parts[1]));
    }

    /// <summary>
    /// 由用途與各部分內容算出指紋（SHA-256）。各部分以長度前綴串接，避免不同切法得到相同字串。
    /// </summary>
    public static string Fingerprint(params string[] parts)
    {
        var builder = new StringBuilder();
        foreach (var part in parts)
        {
            builder.Append(part.Length.ToString(CultureInfo.InvariantCulture)).Append(':').Append(part).Append('|');
        }

        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(builder.ToString())));
    }

    /// <summary>
    /// 由設定的簽章金鑰導出確認碼專用金鑰（與 JWT 簽章用途分開）。
    /// </summary>
    public static byte[] DeriveKey(string secret)
        => HMACSHA256.HashData(Encoding.UTF8.GetBytes(secret), Encoding.UTF8.GetBytes("keel-ai-write-confirmation-v1"));

    private static string Sign(byte[] key, string fingerprint, long minutes)
    {
        var mac = HMACSHA256.HashData(key, Encoding.UTF8.GetBytes(fingerprint + "@" + minutes.ToString(CultureInfo.InvariantCulture)));
        return Convert.ToBase64String(mac, 0, 18).Replace('+', '-').Replace('/', '_');
    }
}
