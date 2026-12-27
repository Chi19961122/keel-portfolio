using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Chi.TradeLog.Services.OAuth;

/// <summary>
/// PKCE（RFC 7636）S256 驗證：換發時客戶端出示 code_verifier，雜湊後必須等於授權時的 code_challenge。
/// </summary>
public static partial class PkceHelper
{
    /// <summary>
    /// 唯一支援的方法。
    /// </summary>
    public const string MethodS256 = "S256";

    /// <summary>
    /// code_challenge 是否為合法的 S256 值（SHA-256 的 base64url，固定 43 字元）。
    /// </summary>
    public static bool IsValidChallenge(string? challenge)
        => challenge is not null && ChallengePattern().IsMatch(challenge);

    /// <summary>
    /// code_verifier 是否符合 RFC 7636 §4.1（43–128 個 unreserved 字元）。
    /// </summary>
    public static bool IsValidVerifier(string? verifier)
        => verifier is not null && VerifierPattern().IsMatch(verifier);

    /// <summary>
    /// 以固定時間比較驗證 code_verifier 與 code_challenge 是否相符。
    /// </summary>
    public static bool Verify(string? verifier, string challenge)
    {
        if (IsValidVerifier(verifier) is false || IsValidChallenge(challenge) is false)
        {
            return false;
        }

        var computed = OAuthTokenHelper.Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(verifier!)));
        return CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(computed), Encoding.ASCII.GetBytes(challenge));
    }

    /// <summary>
    /// 由 code_verifier 算出 S256 的 code_challenge（測試與客戶端模擬用）。
    /// </summary>
    public static string ComputeChallenge(string verifier)
        => OAuthTokenHelper.Base64Url(SHA256.HashData(Encoding.ASCII.GetBytes(verifier)));

    [GeneratedRegex("^[A-Za-z0-9_-]{43}$")]
    private static partial Regex ChallengePattern();

    [GeneratedRegex("^[A-Za-z0-9._~-]{43,128}$")]
    private static partial Regex VerifierPattern();
}
