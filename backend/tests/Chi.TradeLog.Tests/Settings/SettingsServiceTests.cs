using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Services.Settings;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Chi.TradeLog.Tests.Settings;

public class SettingsServiceTests
{
    private const long UserId = 1;

    private static SettingsService CreateService(
        FakeSettingsRepository repository,
        StubAccountTransactionRepository? transactions = null,
        StubTradeRepository? trades = null)
        => new(
            repository,
            transactions ?? new StubAccountTransactionRepository(),
            trades ?? new StubTradeRepository(),
            NullLogger<SettingsService>.Instance);

    [Fact]
    public async Task GetSettingsAsync_GroupsAccountsUnderPlatforms()
    {
        var repository = new FakeSettingsRepository
        {
            Platforms =
            [
                new PlatformDataModel { Id = "p1", Name = "IB" },
                new PlatformDataModel { Id = "p2", Name = "TD" },
            ],
            Accounts =
            [
                new AccountDataModel { Id = "a1", PlatformId = "p1", Name = "Main" },
                new AccountDataModel { Id = "a2", PlatformId = "p1", Name = "Paper" },
                new AccountDataModel { Id = "a3", PlatformId = "p2", Name = "Individual" },
            ],
            Tags = ["breakout"],
        };
        var service = CreateService(repository);

        var settings = await service.GetSettingsAsync(UserId);

        settings.Platforms.Should().HaveCount(2);
        settings.Platforms.First(p => p.Id == "p1").Accounts.Should().HaveCount(2);
        settings.Platforms.First(p => p.Id == "p2").Accounts.Should().ContainSingle();
        settings.Tags.Should().ContainSingle().Which.Should().Be("breakout");
    }

    [Fact]
    public async Task CreatePlatformAsync_GeneratesPrefixedId()
    {
        var repository = new FakeSettingsRepository();
        var service = CreateService(repository);

        var platform = await service.CreatePlatformAsync(UserId, new CreatePlatformInfo { Name = "  New Broker  " });

        platform.Id.Should().StartWith("p");
        platform.Name.Should().Be("New Broker");
        platform.Accounts.Should().BeEmpty();
        repository.InsertedPlatform!.Name.Should().Be("New Broker");
        repository.InsertedPlatform.UserId.Should().Be(UserId);
    }

    [Fact]
    public async Task CreateAccountAsync_ReturnsNull_WhenPlatformMissing()
    {
        var repository = new FakeSettingsRepository { PlatformExists = false };
        var service = CreateService(repository);

        var account = await service.CreateAccountAsync(UserId, new CreateAccountInfo { PlatformId = "nope", Name = "X" });

        account.Should().BeNull();
    }

    [Fact]
    public async Task DisciplineRules_SaveAndGet_RoundTrips()
    {
        var repository = new FakeSettingsRepository();
        var service = CreateService(repository);

        await service.SaveDisciplineRulesAsync(UserId, """{"maxTradesPerDay":5,"revengeMinutes":30}""");
        var rules = await service.GetDisciplineRulesAsync(UserId);

        rules.Should().Be("""{"maxTradesPerDay":5,"revengeMinutes":30}""");
    }

    [Fact]
    public async Task CreateAccountAsync_PersistsPropFirmFields()
    {
        var repository = new FakeSettingsRepository();
        var service = CreateService(repository);

        var account = await service.CreateAccountAsync(UserId, new CreateAccountInfo
        {
            PlatformId = "p1",
            Name = "  Apex 100K #1  ",
            PlanSize = 100000m,
            Stage = "Funded",
            Status = "Passed",
            OpenedOn = new DateOnly(2026, 6, 1),
        });

        account.Should().NotBeNull();
        account!.Name.Should().Be("Apex 100K #1");
        account.PlanSize.Should().Be(100000m);
        account.Stage.Should().Be("Funded");
        account.Status.Should().Be("Passed");
        account.OpenedOn.Should().Be(new DateOnly(2026, 6, 1));
        repository.SavedAccount!.UserId.Should().Be(UserId);
        repository.SavedAccount.PlanSize.Should().Be(100000m);
    }

    [Fact]
    public async Task CreateAccountAsync_DefaultsStageAndStatus_WhenOmitted()
    {
        var repository = new FakeSettingsRepository();
        var service = CreateService(repository);

        var account = await service.CreateAccountAsync(UserId, new CreateAccountInfo { PlatformId = "p1", Name = "X" });

        // 未帶階段／狀態時採資料庫欄位預設的同一組值，不寫入空字串。
        account!.Stage.Should().Be("Evaluation");
        account.Status.Should().Be("Active");
        account.PlanSize.Should().BeNull();
    }

    [Fact]
    public async Task GetSettingsAsync_SurfacesPropFirmFields()
    {
        var repository = new FakeSettingsRepository
        {
            Platforms = [new PlatformDataModel { Id = "p1", Name = "Apex" }],
            Accounts =
            [
                new AccountDataModel
                {
                    Id = "a1",
                    PlatformId = "p1",
                    Name = "Apex 50K",
                    PlanSize = 50000m,
                    Stage = "Funded",
                    Status = "Blown",
                    OpenedOn = new DateOnly(2026, 5, 20),
                },
            ],
        };
        var service = CreateService(repository);

        var settings = await service.GetSettingsAsync(UserId);

        var account = settings.Platforms.Single().Accounts.Single();
        account.PlanSize.Should().Be(50000m);
        account.Stage.Should().Be("Funded");
        account.Status.Should().Be("Blown");
        account.OpenedOn.Should().Be(new DateOnly(2026, 5, 20));
    }

    [Fact]
    public async Task UpdateAccountAsync_KeepsExistingFields_WhenOnlyNameProvided()
    {
        var repository = new FakeSettingsRepository
        {
            Accounts =
            [
                new AccountDataModel
                {
                    Id = "a1",
                    PlatformId = "p1",
                    Name = "Old",
                    PlanSize = 50000m,
                    Stage = "Funded",
                    Status = "Passed",
                    OpenedOn = new DateOnly(2026, 5, 20),
                },
            ],
        };
        var service = CreateService(repository);

        // 既有前端只送 { name }：其餘欄位必須維持原值，不可被洗成預設。
        var account = await service.UpdateAccountAsync(UserId, "a1", new UpdateAccountInfo { Name = " New " });

        account.Should().NotBeNull();
        account!.Name.Should().Be("New");
        account.PlanSize.Should().Be(50000m);
        account.Stage.Should().Be("Funded");
        account.Status.Should().Be("Passed");
        account.OpenedOn.Should().Be(new DateOnly(2026, 5, 20));
    }

    [Fact]
    public async Task UpdateAccountAsync_AppliesProvidedFields()
    {
        var repository = new FakeSettingsRepository
        {
            Accounts = [new AccountDataModel { Id = "a1", PlatformId = "p1", Name = "Old", Stage = "Evaluation", Status = "Active" }],
        };
        var service = CreateService(repository);

        var account = await service.UpdateAccountAsync(UserId, "a1", new UpdateAccountInfo
        {
            Name = "Apex 150K",
            PlanSize = 150000m,
            Stage = "Funded",
            Status = "Blown",
            OpenedOn = new DateOnly(2026, 7, 1),
        });

        account!.PlanSize.Should().Be(150000m);
        account.Stage.Should().Be("Funded");
        account.Status.Should().Be("Blown");
        account.OpenedOn.Should().Be(new DateOnly(2026, 7, 1));
        repository.SavedAccount!.Name.Should().Be("Apex 150K");
    }

    [Fact]
    public async Task UpdateAccountAsync_ArchivesAccount_WhenArchivedTrue()
    {
        var repository = new FakeSettingsRepository
        {
            Accounts = [new AccountDataModel { Id = "a1", PlatformId = "p1", Name = "Old" }],
        };
        var service = CreateService(repository);

        var account = await service.UpdateAccountAsync(UserId, "a1", new UpdateAccountInfo { Name = "Old", Archived = true });

        account!.ArchivedAt.Should().NotBeNull();
        repository.SavedAccount!.ArchivedAt.Should().NotBeNull();
    }

    [Fact]
    public async Task UpdateAccountAsync_KeepsOriginalArchivedAt_WhenArchivedTwice()
    {
        var archivedAt = new DateTimeOffset(2026, 9, 1, 0, 0, 0, TimeSpan.Zero);
        var repository = new FakeSettingsRepository
        {
            Accounts = [new AccountDataModel { Id = "a1", PlatformId = "p1", Name = "Old", ArchivedAt = archivedAt }],
        };
        var service = CreateService(repository);

        var account = await service.UpdateAccountAsync(UserId, "a1", new UpdateAccountInfo { Name = "Old", Archived = true });

        account!.ArchivedAt.Should().Be(archivedAt);
    }

    [Fact]
    public async Task UpdateAccountAsync_Unarchives_WhenArchivedFalse()
    {
        var repository = new FakeSettingsRepository
        {
            Accounts = [new AccountDataModel { Id = "a1", PlatformId = "p1", Name = "Old", ArchivedAt = DateTimeOffset.UtcNow }],
        };
        var service = CreateService(repository);

        var account = await service.UpdateAccountAsync(UserId, "a1", new UpdateAccountInfo { Name = "Old", Archived = false });

        account!.ArchivedAt.Should().BeNull();
        repository.SavedAccount!.ArchivedAt.Should().BeNull();
    }

    [Fact]
    public async Task UpdateAccountAsync_KeepsArchiveState_WhenArchivedOmitted()
    {
        var archivedAt = new DateTimeOffset(2026, 9, 1, 0, 0, 0, TimeSpan.Zero);
        var repository = new FakeSettingsRepository
        {
            Accounts = [new AccountDataModel { Id = "a1", PlatformId = "p1", Name = "Old", ArchivedAt = archivedAt }],
        };
        var service = CreateService(repository);

        // 只改名的請求（Archived = null）不可把封存狀態洗掉。
        var account = await service.UpdateAccountAsync(UserId, "a1", new UpdateAccountInfo { Name = "Renamed" });

        account!.ArchivedAt.Should().Be(archivedAt);
    }

    [Fact]
    public async Task UpdateAccountAsync_ReturnsNull_WhenAccountMissing()
    {
        var repository = new FakeSettingsRepository();
        var service = CreateService(repository);

        var account = await service.UpdateAccountAsync(UserId, "nope", new UpdateAccountInfo { Name = "X" });

        account.Should().BeNull();
        repository.SavedAccount.Should().BeNull();
    }

    [Fact]
    public async Task DeleteAccountAsync_ReturnsHasTransactions_WhenLedgerRowsExist()
    {
        var repository = new FakeSettingsRepository();
        var transactions = new StubAccountTransactionRepository { AccountHasTransactions = true };
        var service = CreateService(repository, transactions);

        var result = await service.DeleteAccountAsync(UserId, "a1");

        // 不靜默刪金流：帶流水的帳戶一律擋下，交由 Controller 回 409。
        result.Should().Be(DeleteResult.HasTransactions);
        repository.DeletedAccountId.Should().BeNull();
    }

    [Fact]
    public async Task DeleteAccountAsync_Deletes_WhenNoLedgerRows()
    {
        var repository = new FakeSettingsRepository();
        var service = CreateService(repository, new StubAccountTransactionRepository { AccountHasTransactions = false });

        var result = await service.DeleteAccountAsync(UserId, "a1");

        result.Should().Be(DeleteResult.Deleted);
        repository.DeletedAccountId.Should().Be("a1");
    }

    [Fact]
    public async Task DeleteAccountAsync_ReturnsNotFound_WhenNoRowAffected()
    {
        var repository = new FakeSettingsRepository { DeleteAffected = 0 };
        var service = CreateService(repository);

        var result = await service.DeleteAccountAsync(UserId, "someone-elses-account");

        result.Should().Be(DeleteResult.NotFound);
    }

    /// <summary>
    /// 帳戶底下還有交易 → 409（<see cref="DeleteResult.HasTrades"/>），且**帳戶沒有被刪**。
    /// <para>
    /// 只斷言回傳值不夠：「擋下了」與「擋下了但還是把帳戶刪掉了」在列舉值上長得一模一樣，
    /// 所以連 <c>DeletedAccountId</c> 一起斷言。
    /// </para>
    /// <para>
    /// mutation 驗證：拿掉 <c>DeleteAccountAsync</c> 的交易檢查，這條會變成 <c>Deleted</c> 而變紅。
    /// </para>
    /// </summary>
    [Fact]
    public async Task DeleteAccountAsync_ReturnsHasTrades_WhenTradesExist()
    {
        var repository = new FakeSettingsRepository();
        var trades = new StubTradeRepository { AccountHasTrades = true };
        var service = CreateService(repository, trades: trades);

        var result = await service.DeleteAccountAsync(UserId, "a1");

        result.Should().Be(DeleteResult.HasTrades);
        repository.DeletedAccountId.Should().BeNull("被擋下的刪除不得留下任何寫入");
    }

    /// <summary>
    /// 多租戶鐵律：查「帳戶是否還有交易」時必須帶著**當前使用者**的 id。
    /// <para>
    /// 少了 user_id 的查詢會看到全體使用者的交易——別人帳戶有交易就擋住我刪自己的帳戶，
    /// 而且回應長得完全正常（只是「刪不掉」），不會有任何錯誤訊息指向租戶條件。
    /// </para>
    /// </summary>
    [Fact]
    public async Task DeleteAccountAsync_ScopesTradeProbeToCurrentUser()
    {
        var repository = new FakeSettingsRepository();
        var trades = new StubTradeRepository();
        var service = CreateService(repository, trades: trades);

        await service.DeleteAccountAsync(UserId, "a1");

        trades.LastAccountProbe.Should().Be((UserId, "a1"));
    }

    /// <summary>
    /// 沒有交易也沒有流水 → 正常刪除。
    /// </summary>
    [Fact]
    public async Task DeleteAccountAsync_Deletes_WhenNoTradesAndNoLedgerRows()
    {
        var repository = new FakeSettingsRepository();
        var service = CreateService(
            repository,
            new StubAccountTransactionRepository { AccountHasTransactions = false },
            new StubTradeRepository { AccountHasTrades = false });

        var result = await service.DeleteAccountAsync(UserId, "a1");

        result.Should().Be(DeleteResult.Deleted);
        repository.DeletedAccountId.Should().Be("a1");
    }

    /// <summary>
    /// 平台底下帳戶還有交易 → 409（<see cref="DeleteResult.HasTrades"/>），平台未被刪。
    /// <para>
    /// 為什麼平台層也要擋：<c>platforms→accounts</c> 是 CASCADE，而 <c>fk_trades_account</c>
    /// 是 <c>DEFERRABLE INITIALLY DEFERRED</c>。若放行，帳戶被 CASCADE 掉、交易懸空，
    /// 外鍵到語句結束才爆——使用者拿到的是 500，不是「請先刪交易」。
    /// </para>
    /// </summary>
    [Fact]
    public async Task DeletePlatformAsync_ReturnsHasTrades_WhenAnyAccountHasTrades()
    {
        var repository = new FakeSettingsRepository();
        var trades = new StubTradeRepository { PlatformHasTrades = true };
        var service = CreateService(repository, trades: trades);

        var result = await service.DeletePlatformAsync(UserId, "p1");

        result.Should().Be(DeleteResult.HasTrades);
        repository.DeletedPlatformId.Should().BeNull();
        trades.LastPlatformProbe.Should().Be((UserId, "p1"), "平台層查詢同樣必須帶 user_id");
    }

    [Fact]
    public async Task DeletePlatformAsync_ReturnsHasTransactions_WhenAnyAccountHasLedgerRows()
    {
        var repository = new FakeSettingsRepository();
        var transactions = new StubAccountTransactionRepository { PlatformHasTransactions = true };
        var service = CreateService(repository, transactions);

        var result = await service.DeletePlatformAsync(UserId, "p1");

        // platforms→accounts 是 CASCADE，若不擋就會連帶刪掉底下帳戶的金流。
        result.Should().Be(DeleteResult.HasTransactions);
        repository.DeletedPlatformId.Should().BeNull();
    }

    [Fact]
    public async Task DeletePlatformAsync_Deletes_WhenNoLedgerRows()
    {
        var repository = new FakeSettingsRepository();
        var service = CreateService(repository);

        var result = await service.DeletePlatformAsync(UserId, "p1");

        result.Should().Be(DeleteResult.Deleted);
        repository.DeletedPlatformId.Should().Be("p1");
    }

    private class FakeSettingsRepository : ISettingsRepository
    {
        public IReadOnlyList<PlatformDataModel> Platforms { get; set; } = [];
        public IReadOnlyList<AccountDataModel> Accounts { get; set; } = [];
        public IReadOnlyList<string> Tags { get; set; } = [];
        public bool PlatformExists { get; set; } = true;

        public int DeleteAffected { get; set; } = 1;

        public PlatformDataModel? InsertedPlatform { get; private set; }
        public AccountDataModel? SavedAccount { get; private set; }
        public string? DeletedAccountId { get; private set; }
        public string? DeletedPlatformId { get; private set; }

        public Task<IReadOnlyList<PlatformDataModel>> GetPlatformsAsync(long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(Platforms);

        public Task<IReadOnlyList<AccountDataModel>> GetAccountsAsync(long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(Accounts);

        public Task<IReadOnlyList<string>> GetTagsAsync(long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(Tags);

        public Task<bool> PlatformExistsAsync(string id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(PlatformExists);

        public Task<AccountDataModel?> GetAccountAsync(string id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(Accounts.FirstOrDefault(account => account.Id == id));

        public string? DisciplineRules { get; set; }

        public Task<string?> GetDisciplineRulesAsync(long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(DisciplineRules);

        public Task<int> UpdateDisciplineRulesAsync(long userId, string rulesJson, CancellationToken cancellationToken = default)
        {
            DisciplineRules = rulesJson;
            return Task.FromResult(1);
        }

        public Task<bool> AccountExistsAsync(string id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(true);

        public Task InsertPlatformAsync(PlatformDataModel platform, CancellationToken cancellationToken = default)
        {
            InsertedPlatform = platform;
            return Task.CompletedTask;
        }

        /// <summary>連帶刪除的日記則數（測試可設定）。</summary>
        public int JournalsDeletedOnDelete { get; set; }

        public Task<(int PlatformsDeleted, int JournalsDeleted)> DeletePlatformWithJournalsAsync(
            string id, long userId, CancellationToken cancellationToken = default)
        {
            DeletedPlatformId = id;
            return Task.FromResult((DeleteAffected, JournalsDeletedOnDelete));
        }

        public Task<int> UpdatePlatformNameAsync(string id, long userId, string name, CancellationToken cancellationToken = default)
            => Task.FromResult(1);

        public Task<int> UpdateAccountAsync(AccountDataModel account, CancellationToken cancellationToken = default)
        {
            SavedAccount = account;
            return Task.FromResult(1);
        }

        public Task InsertAccountAsync(AccountDataModel account, CancellationToken cancellationToken = default)
        {
            SavedAccount = account;
            return Task.CompletedTask;
        }

        public Task<(int AccountsDeleted, int JournalsDeleted)> DeleteAccountWithJournalsAsync(
            string id, long userId, CancellationToken cancellationToken = default)
        {
            DeletedAccountId = id;
            return Task.FromResult((DeleteAffected, JournalsDeletedOnDelete));
        }

        public Task<bool> InsertTagAsync(long userId, string name, CancellationToken cancellationToken = default)
            => Task.FromResult(true);

        public Task<int> DeleteTagAsync(long userId, string name, CancellationToken cancellationToken = default)
            => Task.FromResult(1);
    }
}
