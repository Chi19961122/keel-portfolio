using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Services.ApiTokens;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Mcp;

/// <summary>
/// 個人存取金鑰：產生、雜湊落庫、上限、撤銷與驗證。
/// </summary>
public class ApiTokenServiceTests
{
    private readonly FakeApiTokenRepository _repository = new();
    private readonly ApiTokenService _service;

    public ApiTokenServiceTests()
    {
        _repository.Users[1] = ("user@keel.test", "User", false);
        _service = new ApiTokenService(_repository, new StubTimeProvider(DateTimeOffset.Parse("2026-12-25T00:00:00Z")));
    }

    /// <summary>
    /// 金鑰帶固定前綴、彼此不同，形狀檢查只認前綴與長度。
    /// </summary>
    [Fact]
    public void Helper_GeneratesPrefixedUniqueTokens()
    {
        var first = ApiTokenHelper.GenerateToken();
        var second = ApiTokenHelper.GenerateToken();

        first.Should().StartWith(ApiTokenHelper.Prefix).And.NotBe(second);
        ApiTokenHelper.LooksLikeToken(first).Should().BeTrue();
        ApiTokenHelper.LooksLikeToken("eyJhbGciOiJIUzI1NiJ9.payload.sig").Should().BeFalse();
        ApiTokenHelper.LooksLikeToken(null).Should().BeFalse();
        ApiTokenHelper.Hash(first).Should().HaveLength(64).And.MatchRegex("^[0-9a-f]{64}$");
    }

    /// <summary>
    /// 建立時回傳明文，但存進資料庫的只有雜湊與顯示用前綴——明文外洩只可能發生在那次回應。
    /// </summary>
    [Fact]
    public async Task Create_StoresOnlyHash_AndReturnsPlainTextOnce()
    {
        var result = await _service.CreateAsync(1, "  家裡電腦  ");

        result.Outcome.Should().Be(CreateApiTokenOutcome.Created);
        result.PlainText.Should().StartWith(ApiTokenHelper.Prefix);
        var stored = _repository.Rows.Single();
        stored.Hash.Should().Be(ApiTokenHelper.Hash(result.PlainText!));
        stored.Hash.Should().NotContain(result.PlainText!);
        stored.Row.Name.Should().Be("家裡電腦");
        stored.Row.TokenPrefix.Should().Be(result.PlainText![..13]);
    }

    /// <summary>
    /// 有效金鑰達上限就拒絕；撤銷一把後又能建立。
    /// </summary>
    [Fact]
    public async Task Create_RespectsActiveLimit()
    {
        for (var index = 0; index < ApiTokenService.MaxActiveTokens; index++)
        {
            (await _service.CreateAsync(1, $"k{index}")).Outcome.Should().Be(CreateApiTokenOutcome.Created);
        }

        var blocked = await _service.CreateAsync(1, "one more");
        blocked.Outcome.Should().Be(CreateApiTokenOutcome.LimitReached);
        blocked.PlainText.Should().BeNull();

        (await _service.RevokeAsync(1, _repository.Rows[0].Row.Id)).Should().BeTrue();
        (await _service.CreateAsync(1, "after revoke")).Outcome.Should().Be(CreateApiTokenOutcome.Created);
    }

    /// <summary>
    /// 有效金鑰驗證成功並更新最後使用時間；亂填、撤銷後、別人的 ID 都不行。
    /// </summary>
    [Fact]
    public async Task Authenticate_AcceptsOnlyActiveTokens()
    {
        var created = await _service.CreateAsync(1, "k");
        var token = created.PlainText!;

        var identity = await _service.AuthenticateAsync(token);
        identity.Should().NotBeNull();
        identity!.UserId.Should().Be(1);
        identity.IsDemo.Should().BeFalse();
        _repository.TouchCount.Should().Be(1);

        (await _service.AuthenticateAsync(ApiTokenHelper.GenerateToken())).Should().BeNull();
        (await _service.AuthenticateAsync("not-a-token")).Should().BeNull();

        (await _service.RevokeAsync(2, created.Token!.Id)).Should().BeFalse("不能撤銷別人的金鑰");
        (await _service.RevokeAsync(1, created.Token!.Id)).Should().BeTrue();
        (await _service.AuthenticateAsync(token)).Should().BeNull();
    }
}
