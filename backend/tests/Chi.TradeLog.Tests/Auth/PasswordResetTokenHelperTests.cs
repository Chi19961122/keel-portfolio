using Chi.TradeLog.Services.Auth;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Auth;

public class PasswordResetTokenHelperTests
{
    [Fact]
    public void Hash_IsDeterministic_SameInputSameHash()
    {
        var token = PasswordResetTokenHelper.GenerateToken();

        var first = PasswordResetTokenHelper.Hash(token);
        var second = PasswordResetTokenHelper.Hash(token);

        first.Should().Be(second);
    }

    [Fact]
    public void Hash_IsNotThePlaintext()
    {
        var token = PasswordResetTokenHelper.GenerateToken();

        var hash = PasswordResetTokenHelper.Hash(token);

        hash.Should().NotBe(token);
        // SHA-256 hex 固定 64 字元、僅含小寫十六進位字元。
        hash.Should().HaveLength(64);
        hash.Should().MatchRegex("^[0-9a-f]{64}$");
    }

    [Fact]
    public void Hash_DiffersForDifferentTokens()
    {
        var a = PasswordResetTokenHelper.Hash(PasswordResetTokenHelper.GenerateToken());
        var b = PasswordResetTokenHelper.Hash(PasswordResetTokenHelper.GenerateToken());

        a.Should().NotBe(b);
    }

    [Fact]
    public void GenerateToken_ProducesUnique_UrlSafeTokens()
    {
        var tokens = Enumerable.Range(0, 100).Select(_ => PasswordResetTokenHelper.GenerateToken()).ToList();

        // 唯一性（密碼學亂數，實務上不重複）。
        tokens.Distinct().Should().HaveCount(100);
        // URL-safe base64：不含 '+'、'/'、'='，可安全放入連結。
        tokens.Should().OnlyContain(t => t.IndexOfAny(new[] { '+', '/', '=' }) < 0);
        tokens.Should().OnlyContain(t => t.Length > 0);
    }
}
