using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Services.AccountTransactions;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Transactions;

public class AccountTransactionServiceTests
{
    private const long UserId = 1;
    private const long OtherUserId = 2;

    private static AccountTransactionService CreateService(
        StubAccountTransactionRepository repository,
        StubSettingsRepository? settings = null)
        => new(repository, settings ?? FundedAccountSettings());

    /// <summary>
    /// 預設替身用**資助中（Funded）**帳戶：既有測試驗的是金額符號與帳戶綁定，
    /// 而出金只能記在 Funded 帳戶上。共用替身預設為 Evaluation，若沿用會讓這些測試
    /// 全部撞到階段規則而失焦——階段規則本身另有專屬測試。
    /// </summary>
    private static StubSettingsRepository FundedAccountSettings() => new()
    {
        Account = new AccountDataModel
        {
            UserId = UserId,
            Id = "a1",
            PlatformId = "p1",
            Name = "Main",
            Stage = AccountStages.Funded,
            Status = "Active",
        },
    };

    /// <summary>
    /// 評估中（Evaluation）帳戶的替身，供階段規則測試使用。
    /// </summary>
    private static StubSettingsRepository EvaluationAccountSettings() => new()
    {
        Account = new AccountDataModel
        {
            UserId = UserId,
            Id = "a1",
            PlatformId = "p1",
            Name = "Main",
            Stage = AccountStages.Evaluation,
            Status = "Active",
        },
    };

    private static SaveAccountTransactionInfo Info(string type, decimal amount, string accountId = "a1") => new()
    {
        UserId = UserId,
        AccountId = accountId,
        Type = type,
        Amount = amount,
        OccurredOn = new DateOnly(2026, 7, 20),
    };

    [Theory]
    [InlineData("eval_fee")]
    [InlineData("activation_fee")]
    [InlineData("reset_fee")]
    [InlineData("subscription_fee")]
    public async Task CreateTransactionAsync_StoresFeesAsNegative(string type)
    {
        var repository = new StubAccountTransactionRepository();
        var service = CreateService(repository);

        var (_, dto) = await service.CreateTransactionAsync(Info(type, 159m));

        // API 收正數，符號由類型決定：費用一律入庫為負。
        dto.Should().NotBeNull();
        dto!.Amount.Should().Be(-159m);
        repository.Saved!.Amount.Should().Be(-159m);
        repository.Saved.UserId.Should().Be(UserId);
        repository.Saved.AccountId.Should().Be("a1");
    }

    [Fact]
    public async Task CreateTransactionAsync_StoresPayoutAsPositive()
    {
        var repository = new StubAccountTransactionRepository();
        var service = CreateService(repository);

        var (_, dto) = await service.CreateTransactionAsync(Info("payout", 1200m));

        dto!.Amount.Should().Be(1200m);
        dto.Id.Should().Be(1);
    }

    [Fact]
    public async Task CreateTransactionAsync_IgnoresIncomingSign_AndDerivesFromType()
    {
        var repository = new StubAccountTransactionRepository();
        var service = CreateService(repository);

        // 即使呼叫端硬塞負數（繞過 Validator），符號仍只由類型決定，
        // 不會出現「負的 payout」或「正的費用」這種會污染 KPI 的資料。
        var (_, payout) = await service.CreateTransactionAsync(Info("payout", -1200m));
        var (_, fee) = await service.CreateTransactionAsync(Info("eval_fee", -159m));

        payout!.Amount.Should().Be(1200m);
        fee!.Amount.Should().Be(-159m);
    }

    [Fact]
    public async Task CreateTransactionAsync_ReturnsNull_WhenAccountNotOwnedByUser()
    {
        var repository = new StubAccountTransactionRepository();
        var service = CreateService(repository, new StubSettingsRepository { AccountExists = false });

        var (_, dto) = await service.CreateTransactionAsync(Info("payout", 500m, "someone-elses-account"));

        // 跨租戶綁定：帳戶不屬於本人 → null（Controller 轉 404），且完全不寫入。
        dto.Should().BeNull();
        repository.Saved.Should().BeNull();
        repository.Rows.Should().BeEmpty();
    }

    [Fact]
    public async Task CreateTransactionAsync_TrimsNote_AndNullsWhitespace()
    {
        var repository = new StubAccountTransactionRepository();
        var service = CreateService(repository);

        var (_, withNote) = await service.CreateTransactionAsync(new SaveAccountTransactionInfo
        {
            UserId = UserId,
            AccountId = "a1",
            Type = "reset_fee",
            Amount = 80m,
            OccurredOn = new DateOnly(2026, 7, 20),
            Note = "  第二次 reset  ",
        });
        var (_, blankNote) = await service.CreateTransactionAsync(new SaveAccountTransactionInfo
        {
            UserId = UserId,
            AccountId = "a1",
            Type = "reset_fee",
            Amount = 80m,
            OccurredOn = new DateOnly(2026, 7, 20),
            Note = "   ",
        });

        withNote!.Note.Should().Be("第二次 reset");
        blankNote!.Note.Should().BeNull();
    }

    [Fact]
    public async Task UpdateTransactionAsync_KeepsOriginalAccount_AndRecomputesSign()
    {
        var repository = new StubAccountTransactionRepository();
        repository.Rows.Add(new AccountTransactionDataModel
        {
            Id = 7,
            UserId = UserId,
            AccountId = "a1",
            Type = "eval_fee",
            Amount = -159m,
            OccurredOn = new DateOnly(2026, 7, 1),
        });
        var service = CreateService(repository);

        var (_, dto) = await service.UpdateTransactionAsync(7, new SaveAccountTransactionInfo
        {
            UserId = UserId,
            AccountId = "a2", // 嘗試改綁帳戶：應被忽略
            Type = "payout",
            Amount = 900m,
            OccurredOn = new DateOnly(2026, 7, 25),
        });

        dto.Should().NotBeNull();
        dto!.AccountId.Should().Be("a1");
        dto.Amount.Should().Be(900m);
        dto.OccurredOn.Should().Be(new DateOnly(2026, 7, 25));
    }

    [Fact]
    public async Task UpdateTransactionAsync_ReturnsNull_WhenRowBelongsToAnotherUser()
    {
        var repository = new StubAccountTransactionRepository();
        repository.Rows.Add(new AccountTransactionDataModel
        {
            Id = 7,
            UserId = OtherUserId,
            AccountId = "a9",
            Type = "payout",
            Amount = 5000m,
            OccurredOn = new DateOnly(2026, 7, 1),
        });
        var service = CreateService(repository);

        var (_, dto) = await service.UpdateTransactionAsync(7, new SaveAccountTransactionInfo
        {
            UserId = UserId,
            Type = "payout",
            Amount = 1m,
            OccurredOn = new DateOnly(2026, 7, 2),
        });

        dto.Should().BeNull();
        repository.Rows.Single().Amount.Should().Be(5000m); // 他人資料未被改動
    }

    [Fact]
    public async Task GetTransactionAsync_ReturnsNull_ForAnotherUsersRow()
    {
        var repository = new StubAccountTransactionRepository();
        repository.Rows.Add(new AccountTransactionDataModel
        {
            Id = 7,
            UserId = OtherUserId,
            AccountId = "a9",
            Type = "payout",
            Amount = 5000m,
            OccurredOn = new DateOnly(2026, 7, 1),
        });
        var service = CreateService(repository);

        var dto = await service.GetTransactionAsync(7, UserId);

        dto.Should().BeNull();
    }

    [Fact]
    public async Task GetTransactionsAsync_ScopesToUser_AndFiltersByAccounts()
    {
        var repository = new StubAccountTransactionRepository();
        repository.Rows.AddRange(
        [
            new AccountTransactionDataModel { Id = 1, UserId = UserId, AccountId = "a1", Type = "eval_fee", Amount = -159m, OccurredOn = new DateOnly(2026, 7, 1) },
            new AccountTransactionDataModel { Id = 2, UserId = UserId, AccountId = "a2", Type = "payout", Amount = 800m, OccurredOn = new DateOnly(2026, 7, 5) },
            new AccountTransactionDataModel { Id = 3, UserId = OtherUserId, AccountId = "a9", Type = "payout", Amount = 9999m, OccurredOn = new DateOnly(2026, 7, 9) },
        ]);
        var service = CreateService(repository);

        var all = await service.GetTransactionsAsync(new AccountTransactionQueryInfo { UserId = UserId });
        var filtered = await service.GetTransactionsAsync(new AccountTransactionQueryInfo { UserId = UserId, AccountIds = ["a2"] });

        all.Should().HaveCount(2); // 看不到別的使用者的流水
        all[0].Id.Should().Be(2); // 依日期新到舊
        filtered.Should().ContainSingle().Which.AccountId.Should().Be("a2");
    }

    [Fact]
    public async Task DeleteTransactionAsync_OnlyDeletesOwnRow()
    {
        var repository = new StubAccountTransactionRepository();
        repository.Rows.Add(new AccountTransactionDataModel
        {
            Id = 7,
            UserId = OtherUserId,
            AccountId = "a9",
            Type = "payout",
            Amount = 5000m,
            OccurredOn = new DateOnly(2026, 7, 1),
        });
        var service = CreateService(repository);

        var deleted = await service.DeleteTransactionAsync(7, UserId);

        deleted.Should().BeFalse();
        repository.Rows.Should().ContainSingle();
    }

    /// <summary>
    /// 評估中的帳戶不得記錄出金——走查員在「考核中」帳戶記了 $1,500 出金而 App 毫無異議。
    /// 現實中出金要通過評估、轉為 Funded 之後才會發生。
    /// </summary>
    [Fact]
    public async Task CreateTransactionAsync_RejectsPayout_OnEvaluationAccount()
    {
        var repository = new StubAccountTransactionRepository();
        var service = CreateService(repository, EvaluationAccountSettings());

        var (outcome, dto) = await service.CreateTransactionAsync(Info(AccountTransactionTypes.Payout, 1500m));

        outcome.Should().Be(AccountTransactionMutationResult.StageNotAllowed);
        dto.Should().BeNull();
        repository.Rows.Should().BeEmpty("被擋下時不得寫入任何資料");
    }

    /// <summary>
    /// 編輯路徑也要擋，否則「先用合法類型建立、再改成 payout」就能繞過新增時的檢查。
    /// </summary>
    [Fact]
    public async Task UpdateTransactionAsync_RejectsPayout_OnEvaluationAccount()
    {
        var repository = new StubAccountTransactionRepository
        {
            Rows =
            {
                new AccountTransactionDataModel
                {
                    Id = 7,
                    UserId = UserId,
                    AccountId = "a1",
                    Type = AccountTransactionTypes.EvalFee,
                    Amount = -159m,
                    OccurredOn = new DateOnly(2026, 7, 1),
                },
            },
        };
        var service = CreateService(repository, EvaluationAccountSettings());

        var (outcome, _) = await service.UpdateTransactionAsync(7, new SaveAccountTransactionInfo
        {
            UserId = UserId,
            AccountId = "a1",
            Type = AccountTransactionTypes.Payout,
            Amount = 1500m,
            OccurredOn = new DateOnly(2026, 7, 20),
        });

        outcome.Should().Be(AccountTransactionMutationResult.StageNotAllowed);
        repository.Rows.Single().Type.Should().Be(AccountTransactionTypes.EvalFee, "被擋下時不得改動既有資料");
    }

    /// <summary>
    /// 評估中的帳戶記錄各種**費用**必須照常允許——那正是評估階段會發生的支出。
    /// </summary>
    [Theory]
    [InlineData(AccountTransactionTypes.EvalFee)]
    [InlineData(AccountTransactionTypes.ResetFee)]
    [InlineData(AccountTransactionTypes.SubscriptionFee)]
    [InlineData(AccountTransactionTypes.ActivationFee)]
    public async Task CreateTransactionAsync_AllowsFees_OnEvaluationAccount(string type)
    {
        var repository = new StubAccountTransactionRepository();
        var service = CreateService(repository, EvaluationAccountSettings());

        var (outcome, dto) = await service.CreateTransactionAsync(Info(type, 159m));

        outcome.Should().Be(AccountTransactionMutationResult.Ok);
        dto.Should().NotBeNull();
    }

    /// <summary>
    /// <b>資助中的帳戶記錄評估期費用必須允許</b>——這是刻意的，不是漏擋。
    /// <c>accounts.stage</c> 是**當前**階段，而流水是**歷史**紀錄：現在 Funded 的帳戶
    /// 必然經歷過評估，補記當時付的評估費／重置費／訂閱費完全合法。
    /// 依當前 stage 去擋這些費用，會讓使用者無法補記真的付過的錢。
    /// </summary>
    [Theory]
    [InlineData(AccountTransactionTypes.EvalFee)]
    [InlineData(AccountTransactionTypes.ResetFee)]
    [InlineData(AccountTransactionTypes.SubscriptionFee)]
    [InlineData(AccountTransactionTypes.ActivationFee)]
    public async Task CreateTransactionAsync_AllowsHistoricalFees_OnFundedAccount(string type)
    {
        var repository = new StubAccountTransactionRepository();
        var service = CreateService(repository, FundedAccountSettings());

        var (outcome, dto) = await service.CreateTransactionAsync(Info(type, 159m));

        outcome.Should().Be(AccountTransactionMutationResult.Ok);
        dto.Should().NotBeNull();
    }
}
