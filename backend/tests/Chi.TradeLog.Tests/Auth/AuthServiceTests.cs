using System.Diagnostics;
using System.IdentityModel.Tokens.Jwt;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Users;
using Chi.TradeLog.Services.Auth;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Auth;

public class AuthServiceTests
{
    private static AuthService CreateService(UserDataModel? user)
    {
        var options = Options.Create(new JwtOptions
        {
            Key = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48)),
            Issuer = "test",
            Audience = "test",
            ExpiryMinutes = 60,
        });
        return new AuthService(new FakeUserRepository(user), options);
    }

    [Fact]
    public async Task LoginAsync_ReturnsTokenAndUser_WhenCredentialsValid()
    {
        var user = new UserDataModel
        {
            Id = 1,
            Email = "member@keel.example",
            DisplayName = "Sample User",
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("FixtureOnly2026!"),
        };
        var service = CreateService(user);

        var result = await service.LoginAsync("member@keel.example", "FixtureOnly2026!");

        result.Should().NotBeNull();
        result!.Token.Should().NotBeNullOrWhiteSpace();
        result.User.Name.Should().Be("Sample User");
        result.User.Email.Should().Be("member@keel.example");
    }

    [Fact]
    public async Task LoginAsync_ReturnsNull_WhenPasswordWrong()
    {
        var user = new UserDataModel
        {
            Email = "member@keel.example",
            DisplayName = "Sample User",
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("FixtureOnly2026!"),
        };
        var service = CreateService(user);

        var result = await service.LoginAsync("member@keel.example", "wrong");

        result.Should().BeNull();
    }

    [Fact]
    public async Task LoginAsync_ReturnsNull_WhenUserNotFound()
    {
        var service = CreateService(null);

        var result = await service.LoginAsync("nobody@example.com", "FixtureOnly2026!");

        result.Should().BeNull();
    }

    /// <summary>
    /// 帳號列舉防線（#22）：帳號不存在時仍必須執行一次真正的密碼雜湊驗證。
    /// <para>
    /// 修好前，帳號不存在會短路跳過 <c>BCrypt.Verify</c>，耗時差距是 work factor 的量級
    /// （百毫秒 vs 近乎零），攻擊者可據此穩定判斷某 email 是否已註冊。
    /// </para>
    /// <para>
    /// <b>為什麼用「最小值 ＋ 絕對下限」而不是比較兩條路徑的比值</b>（2026-07 修正）：
    /// 前一版量測兩條路徑的中位數、斷言比值 &gt; 0.5，在 CI／本機負載尖峰下會偽陽性——
    /// 它**先**量存在路徑、**後**量不存在路徑，尖峰若落在前半段就會墊高分母讓比值變小。
    /// （原註解宣稱「比值不受機器快慢影響」只對**穩定**的快慢成立，對**瞬時且不對稱**的負載不成立。）
    /// </para>
    /// <para>
    /// 現在的作法只量不存在路徑、取多次的**最小值**、與一個絕對下限比較。關鍵性質是
    /// **雜訊只會讓量測變慢、不可能變快**，所以負載尖峰只會把數字推得離下限更遠，
    /// 不可能造成偽陽性。而短路版本約 0.001ms，與 20ms 的下限差約兩萬倍，判別力極強。
    /// </para>
    /// <para>
    /// <b>已知的真陽性</b>：若有人把 BCrypt work factor 調到極低（雜湊快過 20ms），本測試會紅。
    /// 那本身就是該被看見的變更，不是誤報。
    /// </para>
    /// </summary>
    [Fact]
    public async Task LoginAsync_StillHashesPassword_WhenUserNotFound()
    {
        // BCrypt 預設 work factor 於一般硬體約需 100–250ms（本機實測中位數約 217ms）。
        // 下限取 20ms：比實測值低一個數量級（不會因機器快而誤報），
        // 又比短路版本的 ~0.001ms 高約兩萬倍（改回短路必紅）。
        const double minimumHashingMilliseconds = 20;

        var elapsed = await MinimumElapsedMillisecondsAsync(
            CreateService(null), "nobody@example.com", samples: 5);

        elapsed.Should().BeGreaterThan(
            minimumHashingMilliseconds,
            "帳號不存在時仍須執行一次 BCrypt 驗證；耗時趨近於零代表短路寫法被改回去了，"
            + "回應時間會洩漏該 email 是否已註冊");
    }

    /// <summary>
    /// 對照組：帳號存在但密碼錯誤，同樣要花上雜湊的時間。
    /// 兩條路徑各自都在下限之上，即為「耗時同量級」。
    /// </summary>
    [Fact]
    public async Task LoginAsync_HashesPassword_WhenPasswordWrong()
    {
        const double minimumHashingMilliseconds = 20;
        var existingUser = new UserDataModel
        {
            Id = 1,
            Email = "member@keel.example",
            DisplayName = "Sample User",
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("FixtureOnly2026!"),
        };

        var elapsed = await MinimumElapsedMillisecondsAsync(
            CreateService(existingUser), "member@keel.example", samples: 5);

        elapsed.Should().BeGreaterThan(minimumHashingMilliseconds);
    }

    /// <summary>
    /// 以錯誤密碼連續呼叫 <c>LoginAsync</c>，回傳耗時的**最小值**（毫秒）。
    /// 取最小值而非中位數：雜訊只會加時間不會減時間，最小值最接近「未被干擾」的真實耗時。
    /// </summary>
    private static async Task<double> MinimumElapsedMillisecondsAsync(
        AuthService service, string email, int samples)
    {
        // 先跑一次暖機，把 JIT 與 BCrypt 靜態初始化的成本排除在量測之外。
        await service.LoginAsync(email, "definitely-wrong");

        var minimum = double.MaxValue;
        for (var i = 0; i < samples; i++)
        {
            var stopwatch = Stopwatch.StartNew();
            await service.LoginAsync(email, "definitely-wrong");
            stopwatch.Stop();
            minimum = Math.Min(minimum, stopwatch.Elapsed.TotalMilliseconds);
        }

        return minimum;
    }

    [Fact]
    public async Task LoginAsync_TokenCarriesVerClaim_MatchingTokenVersion()
    {
        var user = new UserDataModel
        {
            Id = 42,
            Email = "member@keel.example",
            DisplayName = "Sample User",
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("FixtureOnly2026!"),
            TokenVersion = 3,
        };
        var service = CreateService(user);

        var result = await service.LoginAsync("member@keel.example", "FixtureOnly2026!");

        result.Should().NotBeNull();
        var jwt = new JwtSecurityTokenHandler().ReadJwtToken(result!.Token);
        jwt.Claims.Should().Contain(c => c.Type == "ver" && c.Value == "3");
        jwt.Claims.Should().Contain(c => c.Type == "sub" && c.Value == "42");
    }

    [Fact]
    public async Task RefreshAsync_IssuesNewToken_ForExistingUser()
    {
        var user = new UserDataModel { Id = 1, Email = "member@keel.example", DisplayName = "Sample User" };
        var service = CreateService(user);

        var result = await service.RefreshAsync("member@keel.example");

        result.Should().NotBeNull();
        result!.Token.Should().NotBeNullOrWhiteSpace();
        result.User.Email.Should().Be("member@keel.example");
    }

    /// <summary>
    /// 「記住我」決定權杖效期：未勾選用 <c>ExpiryMinutes</c>（測試設 60 分鐘）、
    /// 勾選用 <c>RememberExpiryMinutes</c>（預設 30 天），並把選擇寫進 <c>rem</c> claim。
    /// </summary>
    [Theory]
    [InlineData(false, 60, "false")]
    [InlineData(true, 43200, "true")]
    public async Task LoginAsync_TokenLifetimeAndRemClaim_FollowRemember(
        bool remember, int expectedMinutes, string expectedClaim)
    {
        var user = new UserDataModel
        {
            Id = 1,
            Email = "member@keel.example",
            DisplayName = "Sample User",
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("FixtureOnly2026!"),
        };
        var service = CreateService(user);

        var before = DateTime.UtcNow;
        var result = await service.LoginAsync("member@keel.example", "FixtureOnly2026!", remember);

        result.Should().NotBeNull();
        var jwt = new JwtSecurityTokenHandler().ReadJwtToken(result!.Token);
        jwt.Claims.Should().Contain(c => c.Type == "rem" && c.Value == expectedClaim);
        jwt.ValidTo.Should().BeCloseTo(before.AddMinutes(expectedMinutes), TimeSpan.FromMinutes(1));
    }

    /// <summary>
    /// 換發必須沿用呼叫端帶入的 remember：少了這條，「記住我」的工作階段在第一次換發後
    /// 就會被縮回一般效期（或一般工作階段被拉長成 30 天）。
    /// </summary>
    [Theory]
    [InlineData(false, 60, "false")]
    [InlineData(true, 43200, "true")]
    public async Task RefreshAsync_TokenLifetimeAndRemClaim_FollowRemember(
        bool remember, int expectedMinutes, string expectedClaim)
    {
        var user = new UserDataModel { Id = 1, Email = "member@keel.example", DisplayName = "Sample User" };
        var service = CreateService(user);

        var before = DateTime.UtcNow;
        var result = await service.RefreshAsync("member@keel.example", remember);

        result.Should().NotBeNull();
        var jwt = new JwtSecurityTokenHandler().ReadJwtToken(result!.Token);
        jwt.Claims.Should().Contain(c => c.Type == "rem" && c.Value == expectedClaim);
        jwt.ValidTo.Should().BeCloseTo(before.AddMinutes(expectedMinutes), TimeSpan.FromMinutes(1));
    }

    [Fact]
    public async Task RefreshAsync_ReturnsNull_WhenUserMissing()
    {
        var service = CreateService(null);

        var result = await service.RefreshAsync("gone@example.com");

        result.Should().BeNull();
    }

    private class FakeUserRepository : IUserRepository
    {
        private readonly UserDataModel? _user;

        public FakeUserRepository(UserDataModel? user) => _user = user;

        public Task<UserDataModel?> GetByEmailAsync(string email, CancellationToken cancellationToken = default)
            => Task.FromResult(_user);

        public Task<UserDataModel?> GetByIdAsync(long id, CancellationToken cancellationToken = default)
            => Task.FromResult(_user);

        public Task<IReadOnlyList<UserDataModel>> GetAllAsync(CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<UserDataModel>>(_user is null ? [] : [_user]);

        public Task<bool> ExistsByEmailAsync(string email, CancellationToken cancellationToken = default)
            => Task.FromResult(_user is not null);

        public Task<long> InsertAsync(UserDataModel user, CancellationToken cancellationToken = default)
            => Task.FromResult(1L);

        public Task<int> UpdatePasswordAsync(long id, string passwordHash, CancellationToken cancellationToken = default)
            => Task.FromResult(1);

        public Task<int> UpdateProfileAsync(
            long id, string email, string displayName, bool isAdmin, CancellationToken cancellationToken = default)
            => Task.FromResult(1);

        public Task<int> DeleteAsync(long id, CancellationToken cancellationToken = default)
            => Task.FromResult(1);

        public Task<int> CountAdminsAsync(CancellationToken cancellationToken = default)
            => Task.FromResult(1);

        public Task<int?> GetTokenVersionAsync(long id, CancellationToken cancellationToken = default)
            => Task.FromResult(_user?.TokenVersion);

        public Task<int> BumpTokenVersionAsync(long id, CancellationToken cancellationToken = default)
            => Task.FromResult(1);
    }
}
