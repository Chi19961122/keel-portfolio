using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Users;
using Chi.TradeLog.Services.Auth;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Auth;

public class PasswordResetServiceTests
{
    private static readonly DateTimeOffset Now = new(2026, 7, 16, 12, 0, 0, TimeSpan.Zero);

    private static PasswordResetService CreateService(
        FakeUserRepository users,
        FakePasswordResetRepository resets,
        StubTimeProvider? clock = null)
        => new(users, resets, clock ?? new StubTimeProvider(Now));

    // ---- forgot-password -------------------------------------------------

    [Fact]
    public async Task RequestResetAsync_InsertsRequest_WhenEmailExists_AndNoPending()
    {
        var user = new UserDataModel { Id = 7, Email = "u@example.com" };
        var users = new FakeUserRepository(user);
        var resets = new FakePasswordResetRepository();
        var service = CreateService(users, resets);

        await service.RequestResetAsync("U@Example.com"); // 大小寫不敏感（正規化為小寫）

        resets.Rows.Should().ContainSingle();
        var row = resets.Rows[0];
        row.UserId.Should().Be(7);
        row.TokenHash.Should().BeNull(); // 待處理申請：尚未發放
        row.UsedAt.Should().BeNull();
    }

    [Fact]
    public async Task RequestResetAsync_DoesNothing_WhenEmailNotFound()
    {
        var users = new FakeUserRepository(null); // 查無此帳號
        var resets = new FakePasswordResetRepository();
        var service = CreateService(users, resets);

        await service.RequestResetAsync("ghost@example.com");

        // 防列舉：不存在也不報錯、不留痕跡（Service 回傳行為與存在時一致）。
        resets.Rows.Should().BeEmpty();
    }

    [Fact]
    public async Task RequestResetAsync_DoesNotDuplicate_WhenPendingExists()
    {
        var user = new UserDataModel { Id = 7, Email = "u@example.com" };
        var users = new FakeUserRepository(user);
        var resets = new FakePasswordResetRepository();
        var service = CreateService(users, resets);

        await service.RequestResetAsync("u@example.com");
        await service.RequestResetAsync("u@example.com");

        resets.Rows.Should().ContainSingle(); // 已有待處理申請則不重複 insert
    }

    // ---- reset-link (admin) ---------------------------------------------

    [Fact]
    public async Task GenerateResetLinkAsync_UpgradesPendingRequest_AndStoresHashNotPlaintext()
    {
        var user = new UserDataModel { Id = 7, Email = "u@example.com" };
        var users = new FakeUserRepository(user);
        var resets = new FakePasswordResetRepository();
        var service = CreateService(users, resets);

        await service.RequestResetAsync("u@example.com"); // 先產生待處理申請
        var link = await service.GenerateResetLinkAsync(7);

        link.Should().NotBeNull();
        link!.Token.Should().NotBeNullOrWhiteSpace();
        link.ExpiresAt.Should().Be(Now.AddHours(24)); // 24 小時有效

        // 未新增列，而是把原待處理申請補上 token（發放）。
        resets.Rows.Should().ContainSingle();
        var row = resets.Rows[0];
        row.IssuedAt.Should().Be(Now);
        row.ExpiresAt.Should().Be(Now.AddHours(24));
        // repository 收到的是雜湊、不是明文；明文只出現在回傳。
        row.TokenHash.Should().Be(PasswordResetTokenHelper.Hash(link.Token));
        row.TokenHash.Should().NotBe(link.Token);
    }

    [Fact]
    public async Task GenerateResetLinkAsync_CreatesNewIssued_WhenNoPending()
    {
        var user = new UserDataModel { Id = 7, Email = "u@example.com" };
        var users = new FakeUserRepository(user);
        var resets = new FakePasswordResetRepository();
        var service = CreateService(users, resets);

        var link = await service.GenerateResetLinkAsync(7); // 無待處理申請

        link.Should().NotBeNull();
        resets.Rows.Should().ContainSingle();
        resets.Rows[0].UserId.Should().Be(7);
        resets.Rows[0].TokenHash.Should().Be(PasswordResetTokenHelper.Hash(link!.Token));
    }

    [Fact]
    public async Task GenerateResetLinkAsync_ReturnsNull_WhenUserNotFound()
    {
        var users = new FakeUserRepository(null);
        var resets = new FakePasswordResetRepository();
        var service = CreateService(users, resets);

        var link = await service.GenerateResetLinkAsync(999);

        link.Should().BeNull();
        resets.Rows.Should().BeEmpty();
    }

    // ---- reset-password --------------------------------------------------

    [Fact]
    public async Task ResetPasswordAsync_Succeeds_UpdatesPasswordForTokenUser_MarksUsed_AndBumps()
    {
        var user = new UserDataModel { Id = 7, Email = "u@example.com" };
        var users = new FakeUserRepository(user);
        var resets = new FakePasswordResetRepository();
        var service = CreateService(users, resets);

        var link = await service.GenerateResetLinkAsync(7);
        var ok = await service.ResetPasswordAsync(link!.Token, "brandnewpass");

        ok.Should().BeTrue();
        // 密碼更新給 token 對應的 user_id（不接受 client 指定使用者）。
        users.UpdatedPasswordUserId.Should().Be(7);
        BCrypt.Net.BCrypt.Verify("brandnewpass", users.UpdatedPasswordHash!).Should().BeTrue();
        // 一次性：標記已使用。
        resets.Rows[0].UsedAt.Should().Be(Now);
        // bump 權杖版本號：既有 JWT 立即失效。
        users.BumpedUserId.Should().Be(7);
        users.BumpCount.Should().Be(1);
    }

    [Fact]
    public async Task ResetPasswordAsync_IsOneTimeUse_SecondAttemptFails()
    {
        var user = new UserDataModel { Id = 7, Email = "u@example.com" };
        var users = new FakeUserRepository(user);
        var resets = new FakePasswordResetRepository();
        var service = CreateService(users, resets);

        var link = await service.GenerateResetLinkAsync(7);
        (await service.ResetPasswordAsync(link!.Token, "brandnewpass")).Should().BeTrue();

        // 同一 token 再次重設 → 已使用 → 失敗。
        (await service.ResetPasswordAsync(link.Token, "another-pass")).Should().BeFalse();
        users.BumpCount.Should().Be(1); // 第二次不再更新
    }

    [Fact]
    public async Task ResetPasswordAsync_Fails_WhenTokenNotFound()
    {
        var user = new UserDataModel { Id = 7, Email = "u@example.com" };
        var users = new FakeUserRepository(user);
        var resets = new FakePasswordResetRepository();
        var service = CreateService(users, resets);

        var ok = await service.ResetPasswordAsync("totally-made-up-token", "brandnewpass");

        ok.Should().BeFalse();
        users.UpdatedPasswordHash.Should().BeNull();
        users.BumpCount.Should().Be(0);
    }

    [Fact]
    public async Task ResetPasswordAsync_Fails_WhenExpired()
    {
        var user = new UserDataModel { Id = 7, Email = "u@example.com" };
        var users = new FakeUserRepository(user);
        var resets = new FakePasswordResetRepository();
        var clock = new StubTimeProvider(Now);
        var service = CreateService(users, resets, clock);

        var link = await service.GenerateResetLinkAsync(7); // 於 Now 發放、Now+24h 到期

        clock.Now = Now.AddHours(24).AddSeconds(1); // 過期一秒
        var ok = await service.ResetPasswordAsync(link!.Token, "brandnewpass");

        ok.Should().BeFalse();
        users.BumpCount.Should().Be(0);
    }

    [Fact]
    public async Task ResetPasswordAsync_Fails_AtExactExpiryBoundary()
    {
        var user = new UserDataModel { Id = 7, Email = "u@example.com" };
        var users = new FakeUserRepository(user);
        var resets = new FakePasswordResetRepository();
        var clock = new StubTimeProvider(Now);
        var service = CreateService(users, resets, clock);

        var link = await service.GenerateResetLinkAsync(7); // 到期時間 = Now+24h

        // 剛好到期（now == expires_at）→ 拒絕。
        clock.Now = Now.AddHours(24);
        var atBoundary = await service.ResetPasswordAsync(link!.Token, "brandnewpass");
        atBoundary.Should().BeFalse();

        // 到期前一刻（now < expires_at）→ 接受，佐證界線方向正確。
        clock.Now = Now.AddHours(24).AddTicks(-1);
        var justBefore = await service.ResetPasswordAsync(link.Token, "brandnewpass");
        justBefore.Should().BeTrue();
    }

    /// <summary>
    /// 記憶體版 <see cref="IUserRepository"/> 測試替身：以 email/id 查同一位使用者，
    /// 並記錄密碼更新與版本號 bump 的目標與次數。
    /// </summary>
    private class FakeUserRepository : IUserRepository
    {
        private readonly UserDataModel? _user;

        public FakeUserRepository(UserDataModel? user) => _user = user;

        public long? UpdatedPasswordUserId { get; private set; }
        public string? UpdatedPasswordHash { get; private set; }
        public long? BumpedUserId { get; private set; }
        public int BumpCount { get; private set; }

        public Task<UserDataModel?> GetByEmailAsync(string email, CancellationToken cancellationToken = default)
            => Task.FromResult(_user is not null && _user.Email == email ? _user : null);

        public Task<UserDataModel?> GetByIdAsync(long id, CancellationToken cancellationToken = default)
            => Task.FromResult(_user is not null && _user.Id == id ? _user : null);

        public Task<IReadOnlyList<UserDataModel>> GetAllAsync(CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<UserDataModel>>(_user is null ? [] : [_user]);

        public Task<bool> ExistsByEmailAsync(string email, CancellationToken cancellationToken = default)
            => Task.FromResult(_user is not null && _user.Email == email);

        public Task<long> InsertAsync(UserDataModel user, CancellationToken cancellationToken = default)
            => Task.FromResult(1L);

        public Task<int> UpdatePasswordAsync(long id, string passwordHash, CancellationToken cancellationToken = default)
        {
            UpdatedPasswordUserId = id;
            UpdatedPasswordHash = passwordHash;
            return Task.FromResult(1);
        }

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
        {
            BumpCount++;
            BumpedUserId = id;
            return Task.FromResult(1);
        }
    }
}
