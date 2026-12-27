using Chi.TradeLog.Services.Auth;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Auth;

public class TokenVersionValidatorTests
{
    [Fact]
    public void IsCurrent_ReturnsTrue_WhenVersionsMatch()
    {
        TokenVersionValidator.IsCurrent("5", 5).Should().BeTrue();
    }

    [Fact]
    public void IsCurrent_ReturnsTrue_WhenBothZero()
    {
        // 新使用者版本為 0，權杖 ver 亦為 "0" → 相符（避免把 0 誤判為缺失）。
        TokenVersionValidator.IsCurrent("0", 0).Should().BeTrue();
    }

    [Fact]
    public void IsCurrent_ReturnsFalse_WhenVersionsDiffer()
    {
        TokenVersionValidator.IsCurrent("5", 6).Should().BeFalse();
    }

    [Fact]
    public void IsCurrent_ReturnsFalse_WhenVerClaimNull()
    {
        TokenVersionValidator.IsCurrent(null, 5).Should().BeFalse();
    }

    [Fact]
    public void IsCurrent_ReturnsFalse_WhenVerClaimEmpty()
    {
        TokenVersionValidator.IsCurrent(string.Empty, 5).Should().BeFalse();
    }

    [Fact]
    public void IsCurrent_ReturnsFalse_WhenVerClaimNotInteger()
    {
        TokenVersionValidator.IsCurrent("abc", 5).Should().BeFalse();
    }

    [Fact]
    public void IsCurrent_ReturnsFalse_WhenUserMissing()
    {
        // currentVersion 為 null 代表資料庫查無此使用者 → 拒絕。
        TokenVersionValidator.IsCurrent("5", null).Should().BeFalse();
    }
}
