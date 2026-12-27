using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Repositories.AccountTransactions;
using Chi.TradeLog.Repositories.Data;
using Chi.TradeLog.Repositories.Instruments;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Repositories.Trades;
using Dapper;
using FluentAssertions;
using Microsoft.Extensions.Options;
using Xunit;
using Xunit.Abstractions;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 需要真實 PostgreSQL 的整合測試（**選用**）。
/// <para>
/// 只有設定環境變數 <c>TRADELOG_TEST_DB</c>（連線字串）時才實際執行，否則直接跳過，
/// 讓沒有 docker 的環境仍能 <c>dotnet test</c> 全綠。本專案既有測試一律以替身脫離資料庫，
/// 但「刪除使用者會不會撞 FK」「新 SQL 的欄位名對不對」這兩件事**替身證明不了**，
/// 必須對真實 schema 驗證，故在此提供可重複執行的版本。
/// </para>
/// <para>
/// 執行方式（Windows，docker compose 的 postgres 已啟動）：
/// <c>$env:TRADELOG_TEST_DB="Host=localhost;Port=5432;Database=chitradelog;Username=postgres;Password=postgres"; dotnet test</c>
/// 測試會自建並清掉自己的資料（使用者 email 前綴 <c>b2-itest-</c>），不動既有 seed。
/// </para>
/// </summary>
public partial class DatabaseBackedLedgerTests
{
    private const string ConnectionStringVariable = RequiresTestDatabaseFactAttribute.ConnectionStringVariable;

    private readonly ITestOutputHelper _output;

    public DatabaseBackedLedgerTests(ITestOutputHelper output)
    {
        _output = output;
        // 與正式啟動流程一致：date ↔ DateOnly 的 Dapper 型別處理器。
        SqlMapper.AddTypeHandler(new DateOnlyTypeHandler());
    }

    /// <summary>
    /// 同一人、同一識別碼只能完成一次。不同使用者互不影響，刪除使用者時不留回執。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task WriteReceipts_UniquePerUserAndRemovedWithUser()
    {
        var factory = CreateFactory();
        var first = await SeedAsync(factory);
        var second = await SeedAsync(factory);
        var key = Guid.NewGuid();
        await using var connection = await factory.CreateOpenConnectionAsync();
        const string sql = """
            INSERT INTO write_receipts (user_id, request_id, operation, payload_hash, result)
            VALUES (@UserId, @Key, 'trade', @Hash, 42) ON CONFLICT DO NOTHING;
            """;
        try
        {
            Task<int> InsertAsync(long userId) => connection.ExecuteAsync(sql, new { userId, key, Hash = new byte[32] });
            (await InsertAsync(first.UserId)).Should().Be(1);
            (await InsertAsync(first.UserId)).Should().Be(0);
            (await InsertAsync(second.UserId)).Should().Be(1);
        }
        finally
        {
            await CleanupAsync(factory, first);
            await CleanupAsync(factory, second);
        }
        (await connection.ExecuteScalarAsync<int>(
            "SELECT count(*) FROM write_receipts WHERE user_id = ANY(@Users) AND request_id = @Key",
            new { Users = new[] { first.UserId, second.UserId }, key })).Should().Be(0);
    }

    [RequiresTestDatabaseFact]
    public async Task Instruments_ContainsSixteenCmeSpecs()
    {
        var factory = CreateFactory();

        var repository = new InstrumentRepository(factory);
        var instruments = await repository.GetAllAsync();

        instruments.Should().HaveCount(16);
        instruments.Single(instrument => instrument.Symbol == "MNQ").PointValue.Should().Be(2m);
        instruments.Single(instrument => instrument.Symbol == "M6E").PointValue.Should().Be(12500m);
    }

    [RequiresTestDatabaseFact]
    public async Task AccountTransactionRepository_RoundTripsAgainstRealSchema()
    {
        var factory = CreateFactory();

        var fixture = await SeedAsync(factory);
        try
        {
            var repository = new AccountTransactionRepository(factory);

            var id = await repository.InsertAsync(new AccountTransactionDataModel
            {
                UserId = fixture.UserId,
                AccountId = fixture.AccountId,
                Type = "eval_fee",
                Amount = -159m,
                OccurredOn = new DateOnly(2026, 7, 20),
                Note = "integration test",
            });
            id.Should().BeGreaterThan(0);

            var fetched = await repository.GetByIdAsync(id, fixture.UserId);
            fetched.Should().NotBeNull();
            fetched!.Amount.Should().Be(-159m);
            fetched.OccurredOn.Should().Be(new DateOnly(2026, 7, 20));
            fetched.Note.Should().Be("integration test");

            // 其他使用者讀不到（SQL 的 user_id 條件）。
            (await repository.GetByIdAsync(id, fixture.UserId + 1)).Should().BeNull();

            fetched.Type = "payout";
            fetched.Amount = 1200m;
            fetched.Note = null;
            (await repository.UpdateAsync(fetched)).Should().Be(1);

            var listed = await repository.GetByConditionAsync(new AccountTransactionQueryCondition
            {
                UserId = fixture.UserId,
                AccountIds = [fixture.AccountId],
            });
            listed.Should().ContainSingle();
            listed[0].Amount.Should().Be(1200m);
            listed[0].Note.Should().BeNull();

            (await repository.ExistsForAccountAsync(fixture.UserId, fixture.AccountId)).Should().BeTrue();
            (await repository.ExistsForPlatformAsync(fixture.UserId, fixture.PlatformId)).Should().BeTrue();
            // 刪除保護的查詢一律綁 user_id：別人的流水不會擋住自己的刪除。
            (await repository.ExistsForAccountAsync(fixture.UserId + 1, fixture.AccountId)).Should().BeFalse();

            (await repository.DeleteAsync(id, fixture.UserId)).Should().Be(1);
        }
        finally
        {
            await CleanupAsync(factory, fixture);
        }
    }

    /// <summary>
    /// 匯入與標籤目錄共用交易。保留長標籤原文，僅把目錄放得下的標籤加到本人選項。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ImportCatalog_WritesDistinctUserTagsAndRollsBackOnFailure()
    {
        var factory = CreateFactory();
        var first = await SeedAsync(factory);
        var second = await SeedAsync(factory);
        try
        {
            var trades = new TradeRepository(factory);
            var settings = new SettingsRepository(factory);
            TradeDataModel Row(string account, params string[] tags) => new()
            {
                UserId = first.UserId,
                AccountId = account,
                Symbol = "NQ",
                Side = "Long",
                EntryPrice = 100m,
                ExitPrice = 110m,
                Quantity = 1,
                Pnl = 195.72m,
                TradedOn = new DateOnly(2026, 12, 19),
                Tags = tags,
            };

            var tooLong = new string('長', 65);
            var limit = string.Concat(Enumerable.Repeat("🐈", 64));
            await settings.InsertTagAsync(first.UserId, "known");
            (await trades.InsertManyAsync([
                Row(first.AccountId, "known", "new", "new", tooLong),
                Row(first.AccountId, " new ", "a/b", "", limit),
            ])).Should().Be(2);
            (await settings.GetTagsAsync(first.UserId)).Should().BeEquivalentTo("known", "new", "a/b", limit);
            (await settings.GetTagsAsync(second.UserId)).Should().NotContain("new");

            var requestId = Guid.NewGuid();
            var failed = async () => await trades.InsertManyAsync([
                Row(first.AccountId, "fail"),
                Row("absent", "fail"),
            ], requestId: requestId);
            await failed.Should().ThrowAsync<Npgsql.PostgresException>()
                .Where(error => error.SqlState == Npgsql.PostgresErrorCodes.ForeignKeyViolation);
            (await settings.GetTagsAsync(first.UserId)).Should().NotContain("fail");
            await using var connection = await factory.CreateOpenConnectionAsync();
            var rows = await connection.QueryAsync<string[]>(
                "SELECT tags FROM trades WHERE user_id = @userId", new { userId = first.UserId });
            rows.Should().HaveCount(2);
            rows.SelectMany(tags => tags).Should().Contain(tooLong);
            (await connection.ExecuteScalarAsync<int>(
                "SELECT count(*) FROM write_receipts WHERE user_id = @UserId AND request_id = @RequestId",
                new { first.UserId, requestId })).Should().Be(0);
            (await trades.InsertManyAsync([Row(first.AccountId, "corrected")], requestId: requestId)).Should().Be(1);
            (await settings.GetTagsAsync(first.UserId)).Should().Contain("corrected");
        }
        finally
        {
            await CleanupAsync(factory, first);
            await CleanupAsync(factory, second);
        }
    }

    [RequiresTestDatabaseFact]
    public async Task AccountsRepository_RoundTripsPropFirmColumns()
    {
        var factory = CreateFactory();

        var fixture = await SeedAsync(factory);
        try
        {
            var repository = new SettingsRepository(factory);

            var account = await repository.GetAccountAsync(fixture.AccountId, fixture.UserId);
            account.Should().NotBeNull();
            account!.PlanSize.Should().Be(100000m);
            account.Stage.Should().Be("Funded");
            account.Status.Should().Be("Active");
            account.OpenedOn.Should().Be(new DateOnly(2026, 6, 1));

            account.Status = "Blown";
            account.PlanSize = 150000m;
            account.OpenedOn = null;
            (await repository.UpdateAccountAsync(account)).Should().Be(1);

            var updated = await repository.GetAccountAsync(fixture.AccountId, fixture.UserId);
            updated!.Status.Should().Be("Blown");
            updated.PlanSize.Should().Be(150000m);
            updated.OpenedOn.Should().BeNull();

            // 其他使用者取不到（SQL 的 user_id 條件）。
            (await repository.GetAccountAsync(fixture.AccountId, fixture.UserId + 1)).Should().BeNull();
        }
        finally
        {
            await CleanupAsync(factory, fixture);
        }
    }

    [RequiresTestDatabaseFact]
    public async Task DeleteUser_WithAccountsAndTransactions_CascadesWithoutForeignKeyViolation()
    {
        var factory = CreateFactory();

        var fixture = await SeedAsync(factory);
        var deleted = false;
        try
        {
            await using var connection = await factory.CreateOpenConnectionAsync();
            await connection.ExecuteAsync(
                "INSERT INTO account_transactions (user_id, account_id, type, amount, occurred_on) VALUES (@userId, @accountId, 'eval_fee', -159, DATE '2026-07-20');",
                new { userId = fixture.UserId, accountId = fixture.AccountId });

            // admin 刪除使用者走的就是這一句（UserRepository.DeleteAsync）。
            // account_transactions 的複合外鍵是 NO ACTION **DEFERRABLE INITIALLY DEFERRED**，
            // 連鎖刪除只在語句結束時檢查一致性，故此處不應拋 FK 例外。
            var act = async () => await connection.ExecuteAsync(
                "DELETE FROM users WHERE id = @userId;", new { userId = fixture.UserId });
            await act.Should().NotThrowAsync();
            deleted = true;

            var remainingAccounts = await connection.ExecuteScalarAsync<int>(
                "SELECT COUNT(*) FROM accounts WHERE user_id = @userId;", new { userId = fixture.UserId });
            var remainingTransactions = await connection.ExecuteScalarAsync<int>(
                "SELECT COUNT(*) FROM account_transactions WHERE user_id = @userId;", new { userId = fixture.UserId });

            remainingAccounts.Should().Be(0);
            remainingTransactions.Should().Be(0);
        }
        finally
        {
            if (deleted is false)
            {
                await CleanupAsync(factory, fixture);
            }
        }
    }

    /// <summary>
    /// 建立連線工廠。
    /// <para>
    /// 呼叫端一律標 <see cref="RequiresTestDatabaseFactAttribute"/>，未設定環境變數時測試已被
    /// 略過、不會進到這裡；因此此處**不再回傳 <c>null</c> 讓測試自行短路**——那正是先前
    /// 「沒跑卻報告為通過」的來源。萬一真的沒設定就明確擲例外，不要無聲通過。
    /// </para>
    /// </summary>
    private IDbConnectionFactory CreateFactory()
    {
        var connectionString = Environment.GetEnvironmentVariable(ConnectionStringVariable);
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException(
                $"{ConnectionStringVariable} 未設定，但測試仍被執行——" +
                $"表示 {nameof(RequiresTestDatabaseFactAttribute)} 的略過判斷失效了。");
        }

        _output.WriteLine($"使用 {ConnectionStringVariable} 對真實 PostgreSQL 執行。");
        return new NpgsqlConnectionFactory(Options.Create(new DatabaseOptions { ConnectionString = connectionString }));
    }

    /// <summary>
    /// 建立一組隔離的測試資料（使用者／平台／帳戶），回傳其識別碼。
    /// </summary>
    private static async Task<Fixture> SeedAsync(IDbConnectionFactory factory)
    {
        var suffix = Guid.NewGuid().ToString("N")[..8];
        await using var connection = await factory.CreateOpenConnectionAsync();

        var userId = await connection.ExecuteScalarAsync<long>(
            """
            INSERT INTO users (email, password_hash, display_name, is_admin)
            VALUES (@email, 'not-a-real-hash', 'B2 Integration Test', false)
            RETURNING id;
            """,
            new { email = $"b2-itest-{suffix}@example.invalid" });

        var platformId = $"b2t-p-{suffix}";
        var accountId = $"b2t-a-{suffix}";

        await connection.ExecuteAsync(
            "INSERT INTO platforms (user_id, id, name) VALUES (@userId, @platformId, 'B2 Test Firm');",
            new { userId, platformId });
        await connection.ExecuteAsync(
            """
            INSERT INTO accounts (user_id, id, platform_id, name, plan_size, stage, status, opened_on)
            VALUES (@userId, @accountId, @platformId, 'B2 Test Account', 100000, 'Funded', 'Active', DATE '2026-06-01');
            """,
            new { userId, accountId, platformId });

        return new Fixture(userId, platformId, accountId);
    }

    /// <summary>
    /// 清掉測試資料（刪使用者即連鎖刪除其平台／帳戶／流水）。
    /// </summary>
    private static async Task CleanupAsync(IDbConnectionFactory factory, Fixture fixture)
    {
        await using var connection = await factory.CreateOpenConnectionAsync();
        await connection.ExecuteAsync("DELETE FROM users WHERE id = @userId;", new { userId = fixture.UserId });
    }

    /// <summary>
    /// 測試資料的識別碼。
    /// </summary>
    private record Fixture(long UserId, string PlatformId, string AccountId);
}
