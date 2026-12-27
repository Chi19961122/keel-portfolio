using System.Net;
using System.Net.Http.Json;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Tests.TestAuth;
using Dapper;
using FluentAssertions;

namespace Chi.TradeLog.Tests.Integration;

/// <summary>
/// 透過真實 API 與 PostgreSQL 驗證使用者在失去回應後重送請求的結果。
/// </summary>
public partial class DatabaseBackedLedgerTests
{
    /// <summary>
    /// 試算結果超出資料庫容量須保留既有金額，批次錯誤揭露欄名與索引。修正後可以原識別碼重送。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task TradeAmounts_InvalidCalculationsReturnFieldProblemsWithoutChangingTheLedger()
    {
        var db = CreateFactory();
        var me = await SeedAsync(db);
        try
        {
            using var app = new LedgerApiFactory();
            using var client = ClientFor(app, me);
            var key = Guid.NewGuid();
            object Order(bool invalid) => new
            {
                me.AccountId, sym = "NQ", side = "Long", entry = 100m,
                exit = invalid ? 10000000000m : 110m, qty = invalid ? 100000 : 1, date = "2026-12-20",
            };
            object Batch(bool invalid) => new
            {
                me.AccountId, requestId = key, trades = new[] { Order(false), Order(invalid) },
            };

            using var created = await client.PostAsJsonAsync("/api/trades", Order(false));
            created.StatusCode.Should().Be(HttpStatusCode.Created);
            var original = await created.Content.ReadFromJsonAsync<TradeViewModel>();
            using var added = await client.PostAsJsonAsync("/api/trades", Order(true));
            using var edited = await client.PutAsJsonAsync($"/api/trades/{original!.Id}", Order(true));
            using var imported = await client.PostAsJsonAsync("/api/trades/import", Batch(true));
            foreach (var (response, field) in new[] { (added, "Pnl"), (edited, "Pnl"), (imported, "Trades[1].Pnl") })
            {
                response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
                var error = await response.Content.ReadFromJsonAsync<Microsoft.AspNetCore.Mvc.ValidationProblemDetails>();
                error!.Errors.Should().ContainKey(field);
            }

            await using var connection = await db.CreateOpenConnectionAsync();
            Task<IEnumerable<decimal>> Amounts() => connection.QueryAsync<decimal>(
                "SELECT pnl FROM trades WHERE user_id = @UserId", new { me.UserId });
            (await Amounts()).Should().Equal(195.72m);
            using var corrected = await client.PostAsJsonAsync("/api/trades/import", Batch(false));
            corrected.StatusCode.Should().Be(HttpStatusCode.OK);
            (await Amounts()).Should().Equal(195.72m, 195.72m, 195.72m);
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    /// <summary>
    /// 交易請求同時到達也只能入帳一次。新的識別碼和未提供識別碼的舊版仍可新增相同交易。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ReceiptApi_SameRequestInParallelCreatesOneTradeButAllowsIntentionalDuplicates()
    {
        var db = CreateFactory();
        var me = await SeedAsync(db);
        try
        {
            using var app = new LedgerApiFactory();
            using var client = ClientFor(app, me);
            var key = Guid.NewGuid();
            object Body(Guid? requestId, int exit = 110) => new
            {
                me.AccountId, requestId, sym = "NQ", side = "Long", entry = 100, exit, qty = 1, date = "2026-12-20",
            };
            var ids = await Task.WhenAll(Enumerable.Range(0, 6).Select(async _ =>
            {
                using var response = await client.PostAsJsonAsync("/api/trades", Body(key));
                response.StatusCode.Should().Be(HttpStatusCode.Created);
                var trade = await response.Content.ReadFromJsonAsync<TradeViewModel>();
                trade!.Pnl.Should().Be(195.72m);
                return trade.Id;
            }));
            ids.Distinct().Should().ContainSingle();
            await using var connection = await db.CreateOpenConnectionAsync();
            Task<int> CountAsync() => connection.ExecuteScalarAsync<int>(
                "SELECT count(*) FROM trades WHERE user_id = @UserId", new { me.UserId });
            (await CountAsync()).Should().Be(1);
            using var changed = await client.PostAsJsonAsync("/api/trades", Body(key, 120));
            changed.StatusCode.Should().Be(HttpStatusCode.Conflict);
            (await changed.Content.ReadAsStringAsync()).Should().Contain("RequestId");
            using var empty = await client.PostAsJsonAsync("/api/trades", Body(Guid.Empty));
            empty.StatusCode.Should().Be(HttpStatusCode.BadRequest);
            foreach (var id in new Guid?[] { Guid.NewGuid(), null, null })
            {
                using var fresh = await client.PostAsJsonAsync("/api/trades", Body(id));
                fresh.StatusCode.Should().Be(HttpStatusCode.Created);
            }
            (await CountAsync()).Should().Be(4);
            using var deleted = await client.DeleteAsync($"/api/trades/{ids[0]}");
            deleted.IsSuccessStatusCode.Should().BeTrue();
            using var replay = await client.PostAsJsonAsync("/api/trades", Body(key));
            replay.StatusCode.Should().Be(HttpStatusCode.Conflict);
            (await CountAsync()).Should().Be(3);
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    /// <summary>
    /// 帳目重試取得原本主鍵。另一使用者可用相同識別碼，不可寫入他人帳戶，驗證失敗不占用回執。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ReceiptApi_TransactionScopedByUserAndRejectsAnotherOperation()
    {
        var db = CreateFactory();
        var first = await SeedAsync(db);
        var second = await SeedAsync(db);
        try
        {
            using var app = new LedgerApiFactory();
            var key = Guid.NewGuid();
            foreach (var user in new[] { first, second })
            {
                using var client = ClientFor(app, user);
                const string path = "/api/transactions";
                object Body(string accountId, Guid requestId, string? note = null) => new
                {
                    requestId, accountId, type = "subscription_fee", amount = 86.53m, occurredOn = "2026-12-20", note,
                };
                using var invalid = await client.PostAsJsonAsync(path, Body(user.AccountId, Guid.Empty));
                invalid.StatusCode.Should().Be(HttpStatusCode.BadRequest);
                using var foreign = await client.PostAsJsonAsync(path, Body(user == first ? second.AccountId : first.AccountId, key));
                foreign.StatusCode.Should().Be(HttpStatusCode.NotFound);
                using var initial = await client.PostAsJsonAsync(path, Body(user.AccountId, key));
                using var retry = await client.PostAsJsonAsync(path, Body(user.AccountId, key));
                initial.StatusCode.Should().Be(HttpStatusCode.Created);
                retry.StatusCode.Should().Be(HttpStatusCode.Created);
                var before = await initial.Content.ReadFromJsonAsync<AccountTransactionViewModel>();
                var after = await retry.Content.ReadFromJsonAsync<AccountTransactionViewModel>();
                after!.Id.Should().Be(before!.Id);
                after.Amount.Should().Be(-86.53m);
                using var edited = await client.PostAsJsonAsync(path, Body(user.AccountId, key, "changed"));
                edited.StatusCode.Should().Be(HttpStatusCode.Conflict);
                (await edited.Content.ReadAsStringAsync()).Should().Contain("RequestId");
                using var trade = await client.PostAsJsonAsync("/api/trades", new
                {
                    requestId = key, user.AccountId, sym = "NQ", side = "Long", entry = 1, exit = 2, qty = 1, date = "2026-12-20",
                });
                trade.StatusCode.Should().Be(HttpStatusCode.Conflict);
                await using var connection = await db.CreateOpenConnectionAsync();
                (await connection.ExecuteScalarAsync<decimal>(
                    "SELECT sum(amount) FROM account_transactions WHERE user_id = @UserId", new { user.UserId })).Should().Be(-86.53m);
                using var update = await client.PutAsJsonAsync($"{path}/{before.Id}",
                    new { type = "subscription_fee", amount = 99.12m, occurredOn = "2026-12-20" });
                update.IsSuccessStatusCode.Should().BeTrue();
                using var oldRequest = await client.PostAsJsonAsync(path, Body(user.AccountId, key));
                oldRequest.StatusCode.Should().Be(HttpStatusCode.Conflict);
                (await connection.ExecuteScalarAsync<decimal>(
                    "SELECT sum(amount) FROM account_transactions WHERE user_id = @UserId", new { user.UserId })).Should().Be(-99.12m);
            }
        }
        finally
        {
            await CleanupAsync(db, first);
            await CleanupAsync(db, second);
        }
    }

    /// <summary>
    /// 同一批重試不再次新增交易或標籤。修改列內容或目的地須明確開啟另一筆匯入。
    /// </summary>
    [RequiresTestDatabaseFact]
    public async Task ReceiptApi_WholeBatchIsReplayedWithoutExtraRows()
    {
        var db = CreateFactory();
        var me = await SeedAsync(db);
        try
        {
            using var app = new LedgerApiFactory();
            using var client = ClientFor(app, me);
            var key = Guid.NewGuid();
            const string path = "/api/trades/import";
            object Body(Guid requestId, string tag = "review") => new
            {
                me.AccountId, requestId,
                trades = new[] { "NQ", "ES" }.Select(sym => new
                {
                    destinationAccountId = me.AccountId, sym, side = "Long", entry = 100, exit = 102, qty = 1,
                    date = "2026-12-20", tags = new[] { tag },
                }),
            };
            using var invalid = await client.PostAsJsonAsync(path, Body(Guid.Empty));
            invalid.StatusCode.Should().Be(HttpStatusCode.BadRequest);
            for (var i = 0; i < 2; i++)
            {
                using var response = await client.PostAsJsonAsync(path, Body(key));
                response.StatusCode.Should().Be(HttpStatusCode.OK);
                var result = await response.Content.ReadFromJsonAsync<ImportResultViewModel>();
                result!.Imported.Should().Be(2);
                result.CatalogTags.Should().Contain("review");
            }
            using var changed = await client.PostAsJsonAsync(path, Body(key, "other"));
            changed.StatusCode.Should().Be(HttpStatusCode.Conflict);
            await using var connection = await db.CreateOpenConnectionAsync();
            (await connection.ExecuteScalarAsync<int>("SELECT count(*) FROM trades WHERE user_id = @UserId",
                new { me.UserId })).Should().Be(2);
            (await connection.QueryAsync<string>("SELECT name FROM tags WHERE user_id = @UserId",
                new { me.UserId })).Should().Equal("review");
        }
        finally
        {
            await CleanupAsync(db, me);
        }
    }

    /// <summary>
    /// 以測試專用身分存取暫存帳戶。
    /// </summary>
    private static HttpClient ClientFor(LedgerApiFactory app, Fixture fixture)
    {
        var client = app.CreateClient();
        client.DefaultRequestHeaders.Add(HeaderUserTestAuthHandler.UserHeader, fixture.UserId.ToString());
        return client;
    }
}
