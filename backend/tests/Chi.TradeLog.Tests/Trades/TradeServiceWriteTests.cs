using Chi.TradeLog.Common;
using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Repositories.Trades;
using Chi.TradeLog.Services.Trades;
using Chi.TradeLog.Tests.TestDoubles;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Trades;

public class TradeServiceWriteTests
{
    private const long UserId = 1;

    private static TradeService CreateService(
        CapturingTradeRepository repository,
        StubSettingsRepository? settings = null,
        StubInstrumentRepository? instruments = null)
        => new(repository, settings ?? new StubSettingsRepository(), instruments ?? new StubInstrumentRepository());

    /// <summary>
    /// 單筆及批次使用呼叫端送入的識別碼；不可替舊用戶端自動共用識別碼。
    /// </summary>
    [Fact]
    public async Task LedgerWrites_ForwardOptionalRequestId()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);
        var info = new SaveTradeInfo
        {
            UserId = UserId, AccountId = "a1", Sym = "NQ", Side = "Long", Entry = 100, Exit = 110,
            Qty = 1, TradedOn = new DateOnly(2026, 12, 20),
        };
        var first = Guid.NewGuid();
        var second = Guid.NewGuid();
        await service.CreateTradeAsync(info, requestId: first);
        repository.LastRequestId.Should().Be(first);
        await service.ImportTradesAsync(UserId, "a1", [info], requestId: second);
        repository.LastRequestId.Should().Be(second);
        await service.CreateTradeAsync(info);
        repository.LastRequestId.Should().BeNull();
    }

    /// <summary>
    /// 可輸入的單價與口數相乘仍可能超過 numeric(18,2)。正負都在保留到分之後才判斷。
    /// </summary>
    [Theory]
    [InlineData("Long")]
    [InlineData("Short")]
    public async Task TradeAmounts_ChecksRoundedBoundaryOnBothSides(string side)
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository, instruments: new StubInstrumentRepository
        {
            Instruments = [new() { Symbol = "TEST", PointValue = 100m, RoundTripFee = 0m }],
        });
        SaveTradeInfo Order(decimal entry) => new()
        {
            UserId = UserId, AccountId = "a1", Sym = "TEST", Side = side, Entry = entry,
            Exit = 50000000000000m, Qty = 2, TradedOn = new DateOnly(2026, 12, 20),
        };

        var valid = await service.CreateTradeAsync(Order(0.000026m));
        valid!.Pnl.Should().Be(side == "Long" ? 9999999999999999.99m : -9999999999999999.99m);
        var attempt = () => service.ImportTradesAsync(UserId, "a1", [Order(1m), Order(0.000025m)]);
        await attempt.Should().ThrowAsync<TradeAmountException>()
            .Where(error => error.Field == "Pnl" && error.RowIndex == 1);
        repository.InsertedMany.Should().BeNull();
    }

    /// <summary>
    /// 規格帶出的費用也要驗證。明確淨額不需要先乘出一個不會採用的費前損益。
    /// </summary>
    [Fact]
    public async Task TradeAmounts_ValidatesDerivedFeesAndSkipsUnusedOverflowingMultiplication()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository, instruments: new StubInstrumentRepository
        {
            Instruments = [new() { Symbol = "TEST", PointValue = 99999999999999m, RoundTripFee = 5000000000000000m }],
        });
        SaveTradeInfo Order(decimal? pnl, decimal? charges) => new()
        {
            UserId = UserId, AccountId = "a1", Sym = "TEST", Side = "Long", Entry = 1m,
            Exit = 99999999999999m, Qty = int.MaxValue, TradedOn = new DateOnly(2026, 12, 20),
            Pnl = pnl, Charges = charges,
        };

        var fees = () => service.CreateTradeAsync(Order(null, null));
        await fees.Should().ThrowAsync<TradeAmountException>().Where(error => error.Field == "Charges");
        var automatic = () => service.CreateTradeAsync(Order(null, 1m));
        await automatic.Should().ThrowAsync<TradeAmountException>().Where(error => error.Field == "Pnl");
        repository.Inserted.Should().BeNull();
        var provided = await service.CreateTradeAsync(Order(12.34m, 1m));
        provided!.Pnl.Should().Be(12.34m);
    }

    [Fact]
    public async Task CreateTradeAsync_ComputesPnlAndRAndDate_ForLong()
    {
        var repository = new CapturingTradeRepository(newId: 99);
        var service = CreateService(repository);
        var info = new SaveTradeInfo
        {
            UserId = UserId,
            AccountId = "a1",
            Sym = "aapl",
            Side = "Long",
            Entry = 100m,
            Exit = 110m,
            Qty = 20,
            TradedOn = new DateOnly(2026, 7, 15),
            Tags = [],
        };

        var dto = await service.CreateTradeAsync(info);

        // pnl = (110 - 100) * 20 = 200；r = 200 / 100 = 2
        dto.Should().NotBeNull();
        dto!.Id.Should().Be(99);
        dto.Symbol.Should().Be("AAPL");
        dto.Pnl.Should().Be(200m);
        // 交易日期直接採用輸入的完整日期。
        dto.TradedOn.Should().Be(new DateOnly(2026, 7, 15));
        dto.Tags.Should().BeEmpty();
        repository.Inserted!.AccountId.Should().Be("a1");
        repository.Inserted.UserId.Should().Be(UserId);
    }

    [Fact]
    public async Task CreateTradeAsync_NegativePnl_ForShortWhenPriceRises()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);
        var info = new SaveTradeInfo
        {
            UserId = UserId,
            AccountId = "a1",
            Sym = "TSLA",
            Side = "Short",
            Entry = 100m,
            Exit = 120m,
            Qty = 10,
            TradedOn = new DateOnly(2026, 7, 3),
            Tags = ["news"],
        };

        var dto = await service.CreateTradeAsync(info);

        // Short：pnl = (100 - 120) * 10 = -200
        dto.Should().NotBeNull();
        dto!.Pnl.Should().Be(-200m);
        dto.Tags.Should().ContainSingle().Which.Should().Be("news");
    }

    [Fact]
    public async Task CreateTradeAsync_ReturnsNull_WhenAccountNotOwnedByUser()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository, new StubSettingsRepository { AccountExists = false });

        var dto = await service.CreateTradeAsync(new SaveTradeInfo
        {
            UserId = UserId,
            AccountId = "someone-elses-account",
            Sym = "AAPL",
            Side = "Long",
            Entry = 1m,
            Exit = 2m,
            Qty = 1,
            TradedOn = new DateOnly(2026, 7, 1),
        });

        dto.Should().BeNull();
        repository.Inserted.Should().BeNull(); // 未寫入任何資料
    }


    [Fact]
    public async Task CreateTradeAsync_ComputesContractPnlAndCharges_ForLong()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);
        var info = new SaveTradeInfo
        {
            UserId = UserId,
            AccountId = "a1",
            Sym = "mnq",
            Side = "Long",
            Entry = 21500m,
            Exit = 21550m,
            Qty = 2,
            TradedOn = new DateOnly(2026, 7, 15),
            Tags = [],
        };

        var dto = await service.CreateTradeAsync(info);

        dto!.Pnl.Should().Be(197.32m); // 費前 200 扣除 2 口來回手續費 2.68
        dto.Symbol.Should().Be("MNQ");
        repository.Inserted!.Charges.Should().Be(2.68m);
    }

    [Fact]
    public async Task CreateTradeAsync_ComputesContractPnl_ForShort()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);
        var info = new SaveTradeInfo
        {
            UserId = UserId,
            AccountId = "a1",
            Sym = "MNQ",
            Side = "Short",
            Entry = 21550m,
            Exit = 21500m,
            Qty = 2,
            TradedOn = new DateOnly(2026, 7, 15),
            Tags = [],
        };

        var dto = await service.CreateTradeAsync(info);

        dto!.Pnl.Should().Be(197.32m); // 費前 200 扣除 2 口來回手續費 2.68
    }

    [Fact]
    public async Task CreateTradeAsync_FallsBackToPriceDiff_WhenSymbolHasNoInstrumentSpec()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);
        var info = new SaveTradeInfo
        {
            UserId = UserId,
            AccountId = "a1",
            Sym = "UNKNOWNSYM",
            Side = "Long",
            Entry = 100m,
            Exit = 110m,
            Qty = 10,
            TradedOn = new DateOnly(2026, 7, 15),
            Tags = [],
        };

        var dto = await service.CreateTradeAsync(info);

        // 對不到規格 → fallback (exit-entry)×qty = 100，charges 不自動帶（維持 null）。
        dto!.Pnl.Should().Be(100m);
        repository.Inserted!.Charges.Should().BeNull();
    }


    [Theory]
    [InlineData("Long", 21010, 5, 35)]
    [InlineData("Short", 21010, 5, -45)]
    [InlineData("Long", 21000, 5, -5)]
    [InlineData("Short", 20990, 0, 40)]
    public async Task CreateTradeAsync_ChargesAreDeductedOnce(string side, int exit, int charges, int net)
    {
        var service = CreateService(new CapturingTradeRepository(newId: 1));
        var dto = await service.CreateTradeAsync(new SaveTradeInfo
        {
            UserId = UserId, AccountId = "a1", Sym = "MNQ", Side = side, Entry = 21000m,
            Exit = exit, Qty = 2, Charges = charges, TradedOn = new DateOnly(2026, 7, 15),
        });

        dto!.Pnl.Should().Be(net);
    }

    [Fact]
    public async Task CreateTradeAsync_ExplicitPnlAndCharges_OverrideAutoComputed()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);
        var info = new SaveTradeInfo
        {
            UserId = UserId,
            AccountId = "a1",
            Sym = "MNQ",
            Side = "Long",
            Entry = 21500m,
            Exit = 21550m,
            Qty = 2,
            Pnl = 999m,
            Charges = 5m,
            TradedOn = new DateOnly(2026, 7, 15),
            Tags = [],
        };

        var dto = await service.CreateTradeAsync(info);

        dto!.Pnl.Should().Be(999m);
        repository.Inserted!.Charges.Should().Be(5m);
    }

    [Fact]
    public async Task UpdateTradeAsync_ReturnsNotFound_WhenTradeMissing()
    {
        var repository = new CapturingTradeRepository(newId: 1) { ExistingById = null };
        var service = CreateService(repository);

        var result = await service.UpdateTradeAsync(
            404,
            new SaveTradeInfo { UserId = UserId, Sym = "AAPL", Side = "Long", Entry = 1m, Exit = 2m, Qty = 1, TradedOn = new DateOnly(2026, 7, 1) });

        result.Outcome.Should().Be(UpdateTradeOutcome.NotFound);
        result.Trade.Should().BeNull();
    }

    /// <summary>
    /// 空的 AccountId（不送／null／全空白）＝沿用原帳戶，而且**不得**去查帳戶歸屬——
    /// 舊客戶端的每一次編輯都會走這條路。
    /// </summary>
    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public async Task UpdateTradeAsync_KeepsExistingAccount_WhenAccountIdBlank(string? blank)
    {
        var repository = new CapturingTradeRepository(newId: 1)
        {
            ExistingById = ExistingTrade(accountId: "a1", symbol: "MNQ", tradedOn: new DateOnly(2026, 7, 15)),
        };
        // 帳戶歸屬檢查若被誤觸發，這個替身會回 false 而讓結果變成 NotFound。
        var service = CreateService(repository, new StubSettingsRepository { AccountExists = false });

        var result = await service.UpdateTradeAsync(5, BaseInfo(notes: null, accountId: blank));

        result.Outcome.Should().Be(UpdateTradeOutcome.Success);
        repository.Updated!.AccountId.Should().Be("a1");
    }

    /// <summary>
    /// 搬到不屬於自己的帳戶 → NotFound，且**一列都沒寫**。
    /// <para>
    /// mutation 驗證：把 <c>AccountExistsAsync</c> 的檢查拿掉，這條會變紅。
    /// </para>
    /// </summary>
    [Fact]
    public async Task UpdateTradeAsync_ReturnsNotFound_WhenTargetAccountNotOwned()
    {
        var repository = new CapturingTradeRepository(newId: 1)
        {
            ExistingById = ExistingTrade(accountId: "a1", symbol: "MNQ", tradedOn: new DateOnly(2026, 7, 15)),
        };
        var service = CreateService(repository, new StubSettingsRepository { AccountExists = false });

        var result = await service.UpdateTradeAsync(5, BaseInfo(notes: null, accountId: "someone-elses-account"));

        result.Outcome.Should().Be(UpdateTradeOutcome.NotFound);
        repository.Updated.Should().BeNull("被拒絕的搬移不得寫入任何資料");
    }

    /// <summary>
    /// 改帳戶／商品／日期（筆記鍵三要素）的編輯走**同一條**一般更新路徑並成功——
    /// 逐筆交易筆記（計畫 S2）起筆記以 <c>trade_id</c> 綁定，已沒有「鍵變更 → 搬日記／409」的分支。
    /// <para>
    /// 寫入的列必須保留原交易的 <c>Id</c> 與 <c>UserId</c>：<c>trade_journals</c> 以 (user_id, trade_id)
    /// 綁定交易，這兩欄不變，筆記才會自動跟著這筆交易。
    /// </para>
    /// </summary>
    [Fact]
    public async Task UpdateTradeAsync_KeyFieldsChange_UsesPlainUpdate_AndKeepsIdentity()
    {
        var repository = new CapturingTradeRepository(newId: 1)
        {
            ExistingById = ExistingTrade(accountId: "a1", symbol: "MES", tradedOn: new DateOnly(2026, 7, 14)),
        };
        var service = CreateService(repository);

        // BaseInfo：Sym = MNQ、TradedOn = 2026-07-15、AccountId = a1 → 商品與日期都變了。
        var result = await service.UpdateTradeAsync(5, BaseInfo(notes: null));

        result.Outcome.Should().Be(UpdateTradeOutcome.Success);
        result.Trade!.Symbol.Should().Be("MNQ");
        repository.UpdateCalls.Should().Be(1, "編輯只走一次一般更新，沒有其他寫入路徑");
        repository.Updated!.Id.Should().Be(5);
        repository.Updated.UserId.Should().Be(UserId);
        repository.Updated.Symbol.Should().Be("MNQ");
        repository.Updated.TradedOn.Should().Be(new DateOnly(2026, 7, 15));
    }

    /// <summary>
    /// 讀到之後、更新之前交易被刪掉（UPDATE 影響 0 列）→ NotFound，不得假裝更新成功。
    /// </summary>
    [Fact]
    public async Task UpdateTradeAsync_ReturnsNotFound_WhenUpdateAffectsNoRows()
    {
        var repository = new CapturingTradeRepository(newId: 1)
        {
            ExistingById = ExistingTrade(accountId: "a1", symbol: "MNQ", tradedOn: new DateOnly(2026, 7, 15)),
            UpdateAffected = 0,
        };
        var service = CreateService(repository);

        var result = await service.UpdateTradeAsync(5, BaseInfo(notes: null));

        result.Outcome.Should().Be(UpdateTradeOutcome.NotFound);
        result.Trade.Should().BeNull();
    }

    private static TradeDataModel ExistingTrade(string accountId, string symbol, DateOnly tradedOn) => new()
    {
        Id = 5,
        UserId = UserId,
        AccountId = accountId,
        Symbol = symbol,
        Side = "Long",
        TradedOn = tradedOn,
    };

    [Fact]
    public async Task ImportTradesAsync_BuildsDataModelsWithAccountAndReturnsCount()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);
        var infos = new[]
        {
            new SaveTradeInfo { Sym = "aapl", Side = "Long", Entry = 100m, Exit = 110m, Qty = 10, TradedOn = new DateOnly(2026, 7, 5), Tags = ["breakout"] },
            new SaveTradeInfo { Sym = "tsla", Side = "Short", Entry = 200m, Exit = 190m, Qty = 5, TradedOn = new DateOnly(2026, 7, 8), Tags = [] },
        };

        var result = await service.ImportTradesAsync(UserId, "a1", infos);

        result!.Imported.Should().Be(2);
        result.CatalogTags.Should().Equal("breakout");
        repository.InsertedMany.Should().HaveCount(2);
        repository.InsertedMany!.Should().OnlyContain(t => t.AccountId == "a1" && t.UserId == UserId);
        repository.InsertedMany![0].Symbol.Should().Be("AAPL"); // 正規化為大寫
        repository.InsertedMany![0].Pnl.Should().Be(100m); // (110 - 100) * 10
    }

    [Fact]
    public async Task ImportTradesAsync_UsesProvidedPnl_AndDerivesHoldingFromTimestamps()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);
        var opened = new DateTimeOffset(2030, 1, 2, 11, 54, 0, TimeSpan.Zero);
        var closed = new DateTimeOffset(2030, 1, 2, 12, 6, 30, TimeSpan.Zero);
        var infos = new[]
        {
            // 純合成案例。指定淨額刻意與價差乘上點值和口數的試算結果不同。
            new SaveTradeInfo
            {
                Sym = "MNQ", Side = "Short", Entry = 120m, Exit = 110m, Qty = 3, TradedOn = new DateOnly(2030, 1, 2),
                Pnl = 49.75m, Charges = 1.25m, OpenedAt = opened, ClosedAt = closed, Tags = [],
            },
        };

        var result = await service.ImportTradesAsync(UserId, "a1", infos);

        result!.Imported.Should().Be(1);
        var row = repository.InsertedMany![0];
        row.Pnl.Should().Be(49.75m); // 自動試算會是 (120 - 110) × 2 × 3 - 1.25 = 58.75。
        row.PnlSource.Should().Be("provided");
        row.Charges.Should().Be(1.25m);
        row.OpenedAt.Should().Be(opened);
        row.ClosedAt.Should().Be(closed);
        row.HoldingMinutes.Should().Be(13); // 12 分 30 秒，半分鐘向上取整。
    }

    [Fact]
    public async Task ImportTradesAsync_ComputesPnl_WhenNotProvided()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);
        var infos = new[]
        {
            new SaveTradeInfo { Sym = "AAPL", Side = "Long", Entry = 100m, Exit = 110m, Qty = 10, TradedOn = new DateOnly(2026, 7, 5), Tags = [] },
        };

        await service.ImportTradesAsync(UserId, "a1", infos);

        var row = repository.InsertedMany![0];
        row.Pnl.Should().Be(100m); // (110 - 100) * 10
        row.Charges.Should().BeNull();
        row.OpenedAt.Should().BeNull();
        row.HoldingMinutes.Should().BeNull(); // 缺時間戳時不得編造假持倉時間
    }

    /// <summary>
    /// 匯入代號轉正：命中商品規格就落地存 canonical 代號，與前端 <c>lib/instruments.findInstrument</c>
    /// 鏡射測試表相同的輸入／期望輸出（見 <c>frontend/src/lib/csv.test.ts</c>、<c>pasteImport.test.ts</c>）。
    /// </summary>
    [Theory]
    [InlineData("MNQU6", "MNQ")] // 命中規格 → 存 canonical 代號
    [InlineData("mnqu6", "MNQ")] // 大小寫不敏感
    [InlineData("MNQ 09-26", "MNQ")] // 含空格的月份寫法（NinjaTrader）
    [InlineData("/MNQ", "MNQ")] // thinkorswim 前綴
    [InlineData("MNQ", "MNQ")] // 原本就是 canonical
    [InlineData("AAPL", "AAPL")] // 對不到規格 → 保留原樣（個股）
    [InlineData("MNQX", "MNQX")] // 打錯字，不應被救成 MNQ
    public async Task ImportTradesAsync_NormalizesSymbolToCanonicalInstrumentSpec_WhenMatched(string raw, string expected)
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);
        var infos = new[]
        {
            new SaveTradeInfo { Sym = raw, Side = "Long", Entry = 100m, Exit = 110m, Qty = 1, TradedOn = new DateOnly(2026, 7, 5), Tags = [] },
        };

        await service.ImportTradesAsync(UserId, "a1", infos);

        repository.InsertedMany![0].Symbol.Should().Be(expected);
    }

    [Fact]
    public async Task ImportTradesAsync_ReturnsNull_WhenAccountNotOwnedByUser()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository, new StubSettingsRepository { AccountExists = false });

        var result = await service.ImportTradesAsync(
            UserId,
            "someone-elses-account",
            [new SaveTradeInfo { Sym = "AAPL", Side = "Long", Entry = 1m, Exit = 2m, Qty = 1, TradedOn = new DateOnly(2026, 7, 1) }]);

        result.Should().BeNull();
        repository.InsertedMany.Should().BeNull(); // 未寫入任何資料
    }

    [Fact]
    public async Task DeleteTradeAsync_ReturnsTrue_WhenRowAffected()
    {
        var repository = new CapturingTradeRepository(newId: 1) { DeleteAffected = 1 };
        var service = CreateService(repository);

        var deleted = await service.DeleteTradeAsync(5, UserId);

        deleted.Deleted.Should().BeTrue();
        repository.DeletedUserId.Should().Be(UserId); // 刪除有帶入使用者範圍
    }

    /// <summary>
    /// <c>JournalDeleted</c> 取自「刪除前有沒有交易筆記」，**不是**凍結副本（<c>journal_entries</c>）的清除列數。
    /// <para>
    /// 0029 之後新寫的筆記沒有 <c>source_journal_entry_id</c>、凍結表無副本（清除列數 = 0）；
    /// 用列數判斷會把「有筆記、而且被 cascade 刪掉了」誤報成 <c>false</c>。反之，有副本被清但交易
    /// 已無筆記列的情況（理論上不會發生）也不得回 <c>true</c>。
    /// </para>
    /// </summary>
    [Theory]
    [InlineData(true, 0, true)]
    [InlineData(false, 1, false)]
    [InlineData(false, 0, false)]
    public async Task DeleteTradeAsync_JournalDeleted_FollowsHadTradeJournal_NotFrozenCopyCount(
        bool hadTradeJournal, int frozenCopiesDeleted, bool expected)
    {
        var repository = new CapturingTradeRepository(newId: 1)
        {
            DeleteAffected = 1,
            HadTradeJournal = hadTradeJournal,
            FrozenCopiesDeleted = frozenCopiesDeleted,
        };
        var service = CreateService(repository);

        var deleted = await service.DeleteTradeAsync(5, UserId);

        deleted.JournalDeleted.Should().Be(expected);
    }

    [Fact]
    public async Task UpdateTradeAsync_KeepingLegacyAmounts_DoesNotInventFeesWhenPricesChange()
    {
        var repository = new CapturingTradeRepository(newId: 1)
        {
            ExistingById = new TradeDataModel
            {
                Id = 5, UserId = UserId, AccountId = "a1", EntryPrice = 100m, ExitPrice = 105m,
                Quantity = 1, Symbol = "MNQ", Pnl = 19m, Charges = null, Side = "Long",
            },
        };
        var service = CreateService(repository);
        var info = new SaveTradeInfo
        {
            UserId = UserId, Sym = "MNQ", Side = "Long", Entry = 100m, Exit = 110m, Qty = 1,
            Pnl = 19m, TradedOn = new DateOnly(2026, 7, 15),
        };

        await service.UpdateTradeAsync(5, info);

        repository.Updated!.Pnl.Should().Be(19m);
        repository.Updated.Charges.Should().BeNull();
        repository.Updated.PnlSource.Should().BeNull();
    }

    private class CapturingTradeRepository : ITradeRepository
    {
        private readonly long _newId;

        public CapturingTradeRepository(long newId)
        {
            _newId = newId;
        }

        /// <summary>
        /// 最近一次送入新增或匯入的請求識別碼。
        /// </summary>
        public Guid? LastRequestId { get; private set; }

        public TradeDataModel? Inserted { get; private set; }
        public TradeDataModel? Updated { get; private set; }
        public IReadOnlyList<TradeDataModel>? InsertedMany { get; private set; }
        public TradeDataModel? ExistingById { get; set; } = new() { Id = 1, UserId = 1, AccountId = "a1" };
        public int DeleteAffected { get; set; }
        public long? DeletedUserId { get; private set; }

        public Task<IReadOnlyList<TradeDataModel>> GetByAccountsAsync(
            TradeQueryCondition condition, CancellationToken cancellationToken = default)
            => Task.FromResult<IReadOnlyList<TradeDataModel>>([]);

        public Task<long> InsertAsync(TradeDataModel trade, CancellationToken cancellationToken = default, Guid? requestId = null)
        {
            LastRequestId = requestId;
            Inserted = trade;
            return Task.FromResult(_newId);
        }

        public Task<int> InsertManyAsync(IReadOnlyList<TradeDataModel> trades, CancellationToken cancellationToken = default, Guid? requestId = null)
        {
            LastRequestId = requestId;
            InsertedMany = trades;
            return Task.FromResult(trades.Count);
        }

        /// <summary>UpdateAsync 被呼叫的次數。</summary>
        public int UpdateCalls { get; private set; }

        /// <summary>UpdateAsync 回傳的受影響列數（測試可設定；預設 1）。</summary>
        public int UpdateAffected { get; set; } = 1;

        public Task<int> UpdateAsync(TradeDataModel trade, CancellationToken cancellationToken = default)
        {
            Updated = trade;
            UpdateCalls++;
            return Task.FromResult(UpdateAffected);
        }

        public Task<TradeDataModel?> GetByIdAsync(long id, long userId, CancellationToken cancellationToken = default)
            => Task.FromResult(ExistingById);

        public Task<int> DeleteAsync(long id, long userId, CancellationToken cancellationToken = default)
        {
            DeletedUserId = userId;
            return Task.FromResult(DeleteAffected);
        }

        /// <summary>DeleteWithJournalAsync 回傳的「刪除前是否有交易筆記」（測試可設定）。</summary>
        public bool HadTradeJournal { get; set; }

        /// <summary>DeleteWithJournalAsync 回傳的凍結副本清除列數（測試可設定）。</summary>
        public int FrozenCopiesDeleted { get; set; }

                public Task<(decimal? AverageLoss, int LosingTradeCount)> GetAverageLossAsync(
            long userId, CancellationToken cancellationToken = default)
            => Task.FromResult<(decimal?, int)>((null, 0));

        public Task<(int TradesDeleted, bool HadTradeJournal, int FrozenCopiesDeleted)> DeleteWithJournalAsync(
            long id, long userId, CancellationToken cancellationToken = default)
        {
            DeletedUserId = userId;
            return Task.FromResult((DeleteAffected, HadTradeJournal, FrozenCopiesDeleted));
        }

        public Task<bool> ExistsForAccountAsync(long userId, string accountId, CancellationToken cancellationToken = default)
            => Task.FromResult(false);

        public Task<bool> ExistsForPlatformAsync(long userId, string platformId, CancellationToken cancellationToken = default)
            => Task.FromResult(false);
    }

    /// <summary>
    /// 帶備註建立：原樣存下（去頭尾空白）。
    /// </summary>
    [Fact]
    public async Task CreateTradeAsync_StoresNotes_WhenProvided()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);

        await service.CreateTradeAsync(BaseInfo(notes: "  這筆追高了  "));

        repository.Inserted!.Notes.Should().Be("這筆追高了");
    }

    /// <summary>
    /// 不帶備註建立：必須存 <c>null</c> 而非空字串。
    /// <c>null</c>＝從來沒寫過，空字串＝寫了又刪掉；兩者若混用，UI 分不出
    /// 「沒有備註」與「有一則空備註」（R5 空筆記顯示已儲存就是這個區別沒做好）。
    /// </summary>
    [Fact]
    public async Task CreateTradeAsync_StoresNull_WhenNotesOmitted()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);

        await service.CreateTradeAsync(BaseInfo(notes: null));

        repository.Inserted!.Notes.Should().BeNull();
    }

    /// <summary>
    /// 清空備註（送出空字串或全空白）一律正規化為 <c>null</c>——
    /// 「沒有備註」只保留一種表示法，避免每個消費端都要處理兩種等價狀態。
    /// </summary>
    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("\t\n")]
    public async Task UpdateTradeAsync_NormalisesBlankNotesToNull(string blank)
    {
        var repository = new CapturingTradeRepository(newId: 1)
        {
            ExistingById = new TradeDataModel
            {
                Id = 5,
                UserId = UserId,
                AccountId = "a1",
                Symbol = "MNQ",
                Side = "Long",
                Notes = "原本寫過的備註",
            },
        };
        var service = CreateService(repository);

        await service.UpdateTradeAsync(5, BaseInfo(notes: blank));

        repository.Updated!.Notes.Should().BeNull();
    }

    /// <summary>
    /// 匯入路徑也要帶備註——漏掉的話 CSV／貼上匯入的交易會永遠沒有備註欄。
    /// </summary>
    [Fact]
    public async Task ImportTradesAsync_CarriesNotes()
    {
        var repository = new CapturingTradeRepository(newId: 1);
        var service = CreateService(repository);

        await service.ImportTradesAsync(UserId, "a1", [BaseInfo(notes: "匯入時寫的"), BaseInfo(notes: null)]);

        repository.InsertedMany.Should().NotBeNull().And.HaveCount(2);
        repository.InsertedMany![0].Notes.Should().Be("匯入時寫的");
        repository.InsertedMany[1].Notes.Should().BeNull();
    }

    private static SaveTradeInfo BaseInfo(string? notes, string? accountId = "a1") => new()
    {
        UserId = UserId,
        AccountId = accountId!,
        Sym = "MNQ",
        Side = "Long",
        Entry = 100m,
        Exit = 110m,
        Qty = 1,
        TradedOn = new DateOnly(2026, 7, 15),
        Tags = [],
        Notes = notes,
    };
}
