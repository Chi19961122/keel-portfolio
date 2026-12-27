using Chi.TradeLog.Common.Enums;
using System.IdentityModel.Tokens.Jwt;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.Users;
using Chi.TradeLog.Services.Auth;
using Chi.TradeLog.Services.Users;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Xunit;

namespace Chi.TradeLog.Tests.Users;

public class UserServiceTests
{
    private static UserService CreateService(FakeUserRepository repository, StubSettingsRepository? settings = null)
        => new(repository, settings ?? new StubSettingsRepository());

    [Fact]
    public async Task CreateAsync_UsesDefaultPassword_WhenNoneGiven()
    {
        var repository = new FakeUserRepository();
        var settings = new StubSettingsRepository();
        var service = CreateService(repository, settings);

        var result = await service.CreateAsync(new CreateUserInfo { Email = "New@Example.com", Name = "New User" });

        result.Should().NotBeNull();
        result!.TemporaryPassword.Should().Be(UserService.DefaultPassword);
        result.User.Email.Should().Be("new@example.com"); // 正規化為小寫
        result.User.IsAdmin.Should().BeFalse();
        repository.Inserted.Should().NotBeNull();
        // 儲存的是雜湊而非明碼
        repository.Inserted!.PasswordHash.Should().NotBe(UserService.DefaultPassword);
        BCrypt.Net.BCrypt.Verify(UserService.DefaultPassword, repository.Inserted.PasswordHash).Should().BeTrue();
        // 新使用者植入預設標籤
        settings.InsertedTags.Should().BeEquivalentTo("breakout", "retest", "trend", "reversal", "range", "false-breakout");
    }

    [Fact]
    public async Task CreateAsync_ReturnsNull_WhenEmailExists()
    {
        var repository = new FakeUserRepository { EmailExists = true };
        var service = CreateService(repository);

        var result = await service.CreateAsync(new CreateUserInfo { Email = "dup@example.com", Name = "Dup" });

        result.Should().BeNull();
    }

    [Fact]
    public async Task RegisterAsync_CreatesNonAdminUser_WithHashedPassword_AndNormalizedEmail()
    {
        var repository = new FakeUserRepository();
        var settings = new StubSettingsRepository();
        var service = CreateService(repository, settings);

        var result = await service.RegisterAsync(new RegisterUserInfo
        {
            Email = "New@Example.com",
            Password = "userpass1",
            DisplayName = "  New User  ",
        });

        result.Should().NotBeNull();
        result!.Email.Should().Be("new@example.com"); // 正規化為小寫
        result.Name.Should().Be("New User"); // 去空白
        // 防線：自助註冊一律建立非管理員帳號（Service 層寫死 is_admin=false）。
        result.IsAdmin.Should().BeFalse();
        repository.Inserted.Should().NotBeNull();
        repository.Inserted!.IsAdmin.Should().BeFalse();
        // 儲存的是 BCrypt 雜湊而非明碼，且可用原密碼驗證。
        repository.Inserted.PasswordHash.Should().NotBe("userpass1");
        BCrypt.Net.BCrypt.Verify("userpass1", repository.Inserted.PasswordHash).Should().BeTrue();
        // 新使用者植入預設標籤。
        settings.InsertedTags.Should().BeEquivalentTo("breakout", "retest", "trend", "reversal", "range", "false-breakout");
    }

    [Fact]
    public async Task RegisterAsync_ReturnsNull_WhenEmailExists()
    {
        var repository = new FakeUserRepository { EmailExists = true };
        var service = CreateService(repository);

        var result = await service.RegisterAsync(new RegisterUserInfo
        {
            Email = "dup@example.com",
            Password = "userpass1",
            DisplayName = "Dup",
        });

        result.Should().BeNull();
        repository.Inserted.Should().BeNull(); // email 重複 → 不建立
    }

    [Fact]
    public async Task RegisterAsync_SeedsIdenticalTags_AsAdminCreatePath()
    {
        // 管理員建立路徑。
        var adminRepo = new FakeUserRepository();
        var adminSettings = new StubSettingsRepository();
        await CreateService(adminRepo, adminSettings).CreateAsync(new CreateUserInfo
        {
            Email = "admin-created@example.com",
            Name = "Admin Created",
            Password = "adminset1",
        });

        // 自助註冊路徑。
        var registerRepo = new FakeUserRepository();
        var registerSettings = new StubSettingsRepository();
        await CreateService(registerRepo, registerSettings).RegisterAsync(new RegisterUserInfo
        {
            Email = "self-registered@example.com",
            Password = "userset1",
            DisplayName = "Self Registered",
        });

        // 兩條路徑走同一共用 seed 邏輯 → 植入的標籤逐一相同。
        registerSettings.InsertedTags.Should().NotBeEmpty();
        registerSettings.InsertedTags.Should().Equal(adminSettings.InsertedTags);
    }

    [Fact]
    public async Task Register_ThenRefresh_IssuesTokenWithVerClaim_ForNewUser()
    {
        var repository = new FakeUserRepository();
        var userService = CreateService(repository);
        var authService = new AuthService(repository, Options.Create(new JwtOptions
        {
            Key = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48)),
            Issuer = "test",
            Audience = "test",
            ExpiryMinutes = 60,
        }));

        var created = await userService.RegisterAsync(new RegisterUserInfo
        {
            Email = "fresh@example.com",
            Password = "userpass1",
            DisplayName = "Fresh User",
        });
        created.Should().NotBeNull();

        // 模擬持久化：後續以 email 取回剛建立的使用者（InsertAsync 回傳 id=42、token_version=0）。
        repository.Existing = repository.Inserted;

        var auth = await authService.RefreshAsync(created!.Email);
        auth.Should().NotBeNull();
        var jwt = new JwtSecurityTokenHandler().ReadJwtToken(auth!.Token);
        // token 帶 ver claim（新帳號版本為 0），且 sub 對應新使用者 id。
        jwt.Claims.Should().Contain(c => c.Type == "ver" && c.Value == "0");
        jwt.Claims.Should().Contain(c => c.Type == "sub" && c.Value == "42");
    }

    [Fact]
    public async Task ChangePasswordAsync_ReturnsTrue_WhenCurrentPasswordCorrect()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 1, Email = "u@example.com", PasswordHash = BCrypt.Net.BCrypt.HashPassword("old") },
        };
        var service = CreateService(repository);

        var ok = await service.ChangePasswordAsync(new ChangePasswordInfo { Email = "u@example.com", CurrentPassword = "old", NewPassword = "newpass" });

        ok.Should().Be(UserMutationResult.Ok);
        repository.UpdatedPasswordHash.Should().NotBeNullOrEmpty();
        BCrypt.Net.BCrypt.Verify("newpass", repository.UpdatedPasswordHash!).Should().BeTrue();
    }

    [Fact]
    public async Task ChangePasswordAsync_ReturnsFalse_WhenCurrentPasswordWrong()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 1, Email = "u@example.com", PasswordHash = BCrypt.Net.BCrypt.HashPassword("old") },
        };
        var service = CreateService(repository);

        var ok = await service.ChangePasswordAsync(new ChangePasswordInfo { Email = "u@example.com", CurrentPassword = "wrong", NewPassword = "newpass" });

        ok.Should().Be(UserMutationResult.InvalidCurrentPassword);
    }

    /// <summary>
    /// 示範帳號防劫持：其密碼是公開的，任何人都能登入。若允許改密碼，
    /// **第一個登入的人就能把展示帳號鎖住、其他人再也進不去**。
    /// 這裡連同「不得有任何寫入」一起斷言——只回錯誤但仍寫入等於沒擋。
    /// </summary>
    [Fact]
    public async Task ChangePasswordAsync_Blocked_ForDemoAccount_EvenWithCorrectPassword()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel
            {
                Id = 1,
                Email = "member@keel.example",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("old"),
                IsDemo = true,
            },
        };
        var service = CreateService(repository);

        // 刻意帶「正確的」目前密碼：公開密碼人人都知道，擋不住才是問題所在。
        var result = await service.ChangePasswordAsync(new ChangePasswordInfo
        {
            Email = "member@keel.example",
            CurrentPassword = "old",
            NewPassword = "hijacked",
        });

        result.Should().Be(UserMutationResult.DemoAccountBlocked);
        repository.UpdatedPasswordHash.Should().BeNull("示範帳號不得有任何密碼寫入");
    }

    /// <summary>
    /// 示範帳號不得改個人檔案：email 是登入帳號本身，改掉等於換名劫走整個展示帳號。
    /// </summary>
    [Fact]
    public async Task UpdateOwnProfileAsync_Blocked_ForDemoAccount()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel
            {
                Id = 1,
                Email = "member@keel.example",
                DisplayName = "Sample User",
                IsDemo = true,
            },
        };
        var service = CreateService(repository);

        var result = await service.UpdateOwnProfileAsync(
            "member@keel.example", "Hijacker", "attacker@example.com");

        result.Should().Be(UserMutationResult.DemoAccountBlocked);
        repository.UpdatedProfile.Should().BeNull("示範帳號不得有任何個人檔案寫入");
    }

    /// <summary>
    /// 一般帳號不受影響——防劫持只針對 <c>is_demo</c>，不能誤傷正常使用者。
    /// </summary>
    [Fact]
    public async Task ChangePasswordAsync_StillWorks_ForNonDemoAccount()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel
            {
                Id = 2,
                Email = "real@example.com",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("old"),
                IsDemo = false,
            },
        };
        var service = CreateService(repository);

        var result = await service.ChangePasswordAsync(new ChangePasswordInfo
        {
            Email = "real@example.com",
            CurrentPassword = "old",
            NewPassword = "newpass",
        });

        result.Should().Be(UserMutationResult.Ok);
        repository.UpdatedPasswordHash.Should().NotBeNullOrEmpty();
    }

    [Fact]
    public async Task DeleteAsync_Blocked_WhenLastAdmin()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 1, Email = "a@example.com", IsAdmin = true },
            AdminCount = 1,
        };
        var service = CreateService(repository);

        var result = await service.DeleteAsync(1);

        result.Should().Be(Chi.TradeLog.Common.Enums.UserMutationResult.LastAdminBlocked);
        repository.DeletedId.Should().BeNull(); // 未實際刪除
    }

    [Fact]
    public async Task DeleteAsync_Deletes_WhenAnotherAdminExists()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 1, Email = "a@example.com", IsAdmin = true },
            AdminCount = 2,
        };
        var service = CreateService(repository);

        var result = await service.DeleteAsync(1);

        result.Should().Be(Chi.TradeLog.Common.Enums.UserMutationResult.Ok);
        repository.DeletedId.Should().Be(1);
    }

    [Fact]
    public async Task UpdateAsync_Blocked_WhenDemotingLastAdmin()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 1, Email = "a@example.com", DisplayName = "A", IsAdmin = true },
            AdminCount = 1,
        };
        var service = CreateService(repository);

        var result = await service.UpdateAsync(1, new UpdateUserInfo { Name = "A", Email = "a@example.com", IsAdmin = false });

        result.Should().Be(Chi.TradeLog.Common.Enums.UserMutationResult.LastAdminBlocked);
        repository.UpdatedProfile.Should().BeNull(); // 未實際更新
    }

    [Fact]
    public async Task UpdateAsync_UpdatesProfile_AndNormalizesEmail()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 2, Email = "b@example.com", DisplayName = "B", IsAdmin = false },
            EmailExists = false,
        };
        var service = CreateService(repository);

        var result = await service.UpdateAsync(2, new UpdateUserInfo { Name = "  Bob  ", Email = "New@Example.com", IsAdmin = true });

        result.Should().Be(Chi.TradeLog.Common.Enums.UserMutationResult.Ok);
        repository.UpdatedProfile!.Value.Email.Should().Be("new@example.com");
        repository.UpdatedProfile.Value.Name.Should().Be("Bob");
        repository.UpdatedProfile.Value.IsAdmin.Should().BeTrue();
    }

    [Fact]
    public async Task UpdateOwnProfileAsync_KeepsAdminFlag_AndNormalizesEmail()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 3, Email = "me@example.com", DisplayName = "Me", IsAdmin = true },
            EmailExists = false,
        };
        var service = CreateService(repository);

        var result = await service.UpdateOwnProfileAsync("me@example.com", "  New Name ", "New@Example.com");

        result.Should().Be(Chi.TradeLog.Common.Enums.UserMutationResult.Ok);
        repository.UpdatedProfile!.Value.Email.Should().Be("new@example.com");
        repository.UpdatedProfile.Value.Name.Should().Be("New Name");
        repository.UpdatedProfile.Value.IsAdmin.Should().BeTrue(); // 本人不得自改權限，沿用原值
    }

    [Fact]
    public async Task UpdateOwnProfileAsync_Conflict_WhenEmailTakenByOther()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 3, Email = "me@example.com", DisplayName = "Me" },
            EmailExists = true,
        };
        var service = CreateService(repository);

        var result = await service.UpdateOwnProfileAsync("me@example.com", "Me", "taken@example.com");

        result.Should().Be(Chi.TradeLog.Common.Enums.UserMutationResult.EmailConflict);
        repository.UpdatedProfile.Should().BeNull();
    }

    [Fact]
    public async Task ResetPasswordAsync_ReturnsDefault_ForExistingUser()
    {
        var repository = new FakeUserRepository { Existing = new UserDataModel { Id = 5, Email = "u@example.com" } };
        var service = CreateService(repository);

        var password = await service.ResetPasswordAsync(5);

        password.Should().Be(UserService.DefaultPassword);
    }

    [Fact]
    public async Task ResetPasswordAsync_BumpsTokenVersion()
    {
        var repository = new FakeUserRepository { Existing = new UserDataModel { Id = 5, Email = "u@example.com" } };
        var service = CreateService(repository);

        await service.ResetPasswordAsync(5);

        repository.BumpCount.Should().Be(1);
        repository.BumpedId.Should().Be(5);
    }

    [Fact]
    public async Task ChangePasswordAsync_BumpsTokenVersion_WhenSuccessful()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 1, Email = "u@example.com", PasswordHash = BCrypt.Net.BCrypt.HashPassword("old") },
        };
        var service = CreateService(repository);

        await service.ChangePasswordAsync(new ChangePasswordInfo { Email = "u@example.com", CurrentPassword = "old", NewPassword = "newpass" });

        repository.BumpCount.Should().Be(1);
        repository.BumpedId.Should().Be(1);
    }

    [Fact]
    public async Task ChangePasswordAsync_DoesNotBump_WhenCurrentPasswordWrong()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 1, Email = "u@example.com", PasswordHash = BCrypt.Net.BCrypt.HashPassword("old") },
        };
        var service = CreateService(repository);

        await service.ChangePasswordAsync(new ChangePasswordInfo { Email = "u@example.com", CurrentPassword = "wrong", NewPassword = "newpass" });

        repository.BumpCount.Should().Be(0);
    }

    [Fact]
    public async Task UpdateAsync_BumpsTokenVersion_WhenEmailChanged()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 2, Email = "old@example.com", DisplayName = "B", IsAdmin = false },
            EmailExists = false,
        };
        var service = CreateService(repository);

        await service.UpdateAsync(2, new UpdateUserInfo { Name = "B", Email = "new@example.com", IsAdmin = false });

        repository.BumpCount.Should().Be(1);
        repository.BumpedId.Should().Be(2);
    }

    [Fact]
    public async Task UpdateAsync_DoesNotBump_WhenEmailUnchanged()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 2, Email = "same@example.com", DisplayName = "B", IsAdmin = false },
            EmailExists = false,
        };
        var service = CreateService(repository);

        // 只改名稱／管理員旗標，email 不變 → 不 bump（不影響現有 session）。
        await service.UpdateAsync(2, new UpdateUserInfo { Name = "Renamed", Email = "same@example.com", IsAdmin = true });

        repository.BumpCount.Should().Be(0);
    }

    [Fact]
    public async Task UpdateOwnProfileAsync_BumpsTokenVersion_WhenEmailChanged()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 3, Email = "old@example.com", DisplayName = "Me", IsAdmin = true },
            EmailExists = false,
        };
        var service = CreateService(repository);

        await service.UpdateOwnProfileAsync("old@example.com", "Me", "new@example.com");

        repository.BumpCount.Should().Be(1);
        repository.BumpedId.Should().Be(3);
    }

    [Fact]
    public async Task UpdateOwnProfileAsync_DoesNotBump_WhenEmailUnchanged()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel { Id = 3, Email = "me@example.com", DisplayName = "Me", IsAdmin = true },
            EmailExists = false,
        };
        var service = CreateService(repository);

        // 只改名稱，email 不變 → 不 bump。
        await service.UpdateOwnProfileAsync("me@example.com", "New Name", "me@example.com");

        repository.BumpCount.Should().Be(0);
    }

    [Fact]
    public async Task ChangePassword_ThenRefresh_IssuesTokenWithBumpedVersion()
    {
        var repository = new FakeUserRepository
        {
            Existing = new UserDataModel
            {
                Id = 1,
                Email = "u@example.com",
                DisplayName = "U",
                PasswordHash = BCrypt.Net.BCrypt.HashPassword("old"),
                TokenVersion = 0,
            },
        };
        var userService = CreateService(repository);
        var authService = new AuthService(repository, Options.Create(new JwtOptions
        {
            Key = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(48)),
            Issuer = "test",
            Audience = "test",
            ExpiryMinutes = 60,
        }));

        var changed = await userService.ChangePasswordAsync(
            new ChangePasswordInfo { Email = "u@example.com", CurrentPassword = "old", NewPassword = "newpass" });
        changed.Should().Be(UserMutationResult.Ok);
        repository.Existing!.TokenVersion.Should().Be(1); // bump 先於簽發

        // 呼叫端（AuthController）於改密碼後重新簽發：新權杖攜帶 bump 後的版本。
        var auth = await authService.RefreshAsync("u@example.com");
        auth.Should().NotBeNull();
        var jwt = new JwtSecurityTokenHandler().ReadJwtToken(auth!.Token);
        jwt.Claims.Should().Contain(c => c.Type == "ver" && c.Value == "1");
    }

    private class FakeUserRepository : IUserRepository
    {
        public bool EmailExists { get; set; }
        public UserDataModel? Existing { get; set; }
        public UserDataModel? Inserted { get; private set; }
        public string? UpdatedPasswordHash { get; private set; }

        public Task<UserDataModel?> GetByEmailAsync(string email, CancellationToken cancellationToken = default)
            => Task.FromResult(Existing);

        public Task<UserDataModel?> GetByIdAsync(long id, CancellationToken cancellationToken = default)
            => Task.FromResult(Existing);

        public Task<IReadOnlyList<UserDataModel>> GetAllAsync(CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<UserDataModel>>([]);

        public Task<bool> ExistsByEmailAsync(string email, CancellationToken cancellationToken = default)
            => Task.FromResult(EmailExists);

        public Task<long> InsertAsync(UserDataModel user, CancellationToken cancellationToken = default)
        {
            Inserted = user;
            return Task.FromResult(42L);
        }

        public Task<int> UpdatePasswordAsync(long id, string passwordHash, CancellationToken cancellationToken = default)
        {
            UpdatedPasswordHash = passwordHash;
            return Task.FromResult(1);
        }

        public Task<int> UpdateProfileAsync(
            long id, string email, string displayName, bool isAdmin, CancellationToken cancellationToken = default)
        {
            UpdatedProfile = (email, displayName, isAdmin);
            return Task.FromResult(1);
        }

        public Task<int> DeleteAsync(long id, CancellationToken cancellationToken = default)
        {
            DeletedId = id;
            return Task.FromResult(1);
        }

        public Task<int> CountAdminsAsync(CancellationToken cancellationToken = default)
            => Task.FromResult(AdminCount);

        public Task<int?> GetTokenVersionAsync(long id, CancellationToken cancellationToken = default)
            => Task.FromResult(Existing?.TokenVersion);

        public Task<int> BumpTokenVersionAsync(long id, CancellationToken cancellationToken = default)
        {
            BumpCount++;
            BumpedId = id;
            // 反映真實資料庫行為：遞增當前使用者的版本號，讓後續重新簽發的權杖攜帶新版本。
            if (Existing is not null)
            {
                Existing.TokenVersion++;
            }
            return Task.FromResult(1);
        }

        public int AdminCount { get; set; } = 2;
        public (string Email, string Name, bool IsAdmin)? UpdatedProfile { get; private set; }
        public long? DeletedId { get; private set; }
        public int BumpCount { get; private set; }
        public long? BumpedId { get; private set; }
    }
}
