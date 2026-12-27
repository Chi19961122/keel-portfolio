using Chi.TradeLog.Common;
using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Common.Text;
using Chi.TradeLog.Repositories.Instruments;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Repositories.Trades;
using Chi.TradeLog.Services.Mapping;

namespace Chi.TradeLog.Services.Trades;

/// <summary>
/// 交易 Service 實作。將 InfoModel 轉為 Condition 查詢並回傳 Dto；
/// 寫入時依商品規格（期貨 point value）計算損益、R 值與持倉時間等衍生欄位，並驗證帳戶歸屬（多租戶隔離）。
/// </summary>
public class TradeService : ITradeService
{
    private readonly ITradeRepository _repository;
    private readonly ISettingsRepository _settingsRepository;
    private readonly IInstrumentRepository _instrumentRepository;

    /// <summary>
    /// 建立交易 Service。
    /// </summary>
    public TradeService(
        ITradeRepository repository,
        ISettingsRepository settingsRepository,
        IInstrumentRepository instrumentRepository)
    {
        _repository = repository;
        _settingsRepository = settingsRepository;
        _instrumentRepository = instrumentRepository;
    }

    /// <summary>
    /// 依查詢資訊取得交易：將 InfoModel 轉為 Condition 查詢（以使用者為範圍），再把 DataModel 轉為 Dto 回傳。
    /// </summary>
    public async Task<IReadOnlyList<TradeDto>> GetTradesAsync(
        TradeQueryInfo info,
        CancellationToken cancellationToken = default)
    {
        var condition = ServiceMapper.ToCondition(info);
        var data = await _repository.GetByAccountsAsync(condition, cancellationToken);
        return data.Select(ServiceMapper.ToDto).ToArray();
    }

    /// <summary>
    /// 新增一筆交易：驗證帳戶歸屬後計算衍生欄位並寫入；帳戶不屬於使用者時回傳 <c>null</c>。
    /// </summary>
    public async Task<TradeDto?> CreateTradeAsync(
        SaveTradeInfo info,
        CancellationToken cancellationToken = default,
        Guid? requestId = null)
    {
        var owned = await _settingsRepository.AccountExistsAsync(info.AccountId, info.UserId, cancellationToken);
        if (owned is false)
        {
            return null;
        }

        var instrument = await FindInstrumentAsync(info.Sym, cancellationToken);
        var dataModel = BuildDataModel(info, instrument);
        dataModel.UserId = info.UserId;
        dataModel.AccountId = info.AccountId;
        var newId = await _repository.InsertAsync(dataModel, cancellationToken, requestId);
        dataModel.Id = newId;
        return ServiceMapper.ToDto(dataModel);
    }

    /// <summary>
    /// 批次匯入多筆交易：驗證帳戶歸屬後逐筆計算衍生欄位，於單一 transaction 內新增；
    /// 帳戶不屬於使用者時回傳 <c>null</c>，否則回傳新增筆數與「代號對不到規格」的統計。
    /// </summary>
    public async Task<ImportTradesResult?> ImportTradesAsync(
        long userId,
        string accountId,
        IReadOnlyList<SaveTradeInfo> infos,
        CancellationToken cancellationToken = default,
        Guid? requestId = null)
    {
        var owned = await _settingsRepository.AccountExistsAsync(accountId, userId, cancellationToken);
        if (owned is false)
        {
            return null;
        }

        if (infos.Count == 0)
        {
            return new ImportTradesResult { Imported = 0 };
        }

        // 單一帳戶維持原有流程。多帳戶先一次驗完歸屬，再交給同一個資料庫交易寫入。
        var destinations = infos.Select(row => row.AccountId)
            .Where(id => string.IsNullOrWhiteSpace(id) is false && id != accountId)
            .ToHashSet(StringComparer.Ordinal);
        if (destinations.Count > 0)
        {
            var accounts = await _settingsRepository.GetAccountsAsync(userId, cancellationToken);
            if (destinations.IsSubsetOf(accounts.Select(account => account.Id)) is false)
            {
                return null;
            }
        }

        var instrumentLookup = await BuildInstrumentLookupAsync(cancellationToken);
        var unmatchedSymbols = new List<string>();
        var unmatchedRowCount = 0;
        var dataModels = infos
            .Select((info, index) =>
            {
                var instrument = MatchInstrument(instrumentLookup, info.Sym);
                if (instrument is null)
                {
                    unmatchedRowCount++;
                    var symbol = info.Sym.Trim().ToUpperInvariant();
                    if (unmatchedSymbols.Contains(symbol) is false)
                    {
                        unmatchedSymbols.Add(symbol);
                    }
                }

                var dataModel = BuildDataModel(info, instrument, rowIndex: index);
                if (instrument is not null)
                {
                    // 匯入代號轉正：命中商品規格就落地存 canonical 代號（如 MNQU6 → MNQ），
                    // 與手動輸入（前端晶片選擇器只給得出 canonical 代號）對齊，讓 Reports 分組與
                    // journal key（account+symbol+date）不會把同商品的不同寫法當成不同群組。
                    // 刻意只在 Import 這裡覆寫，不動 BuildDataModel 共用邏輯本身（2.3 鏡射不變量
                    // 的 `sym 大寫` 規則涵蓋 Create/Update，這兩條路徑的代號本就已是 canonical，
                    // 不需要、也不該在這裡連帶被改變語意）。
                    dataModel.Symbol = instrument.Symbol;
                }

                dataModel.UserId = userId;
                dataModel.AccountId = string.IsNullOrWhiteSpace(info.AccountId) ? accountId : info.AccountId;
                return dataModel;
            })
            .ToList();

        var imported = await _repository.InsertManyAsync(dataModels, cancellationToken, requestId);
        return new ImportTradesResult
        {
            Imported = imported,
            CatalogTags = TagText.CatalogNames(dataModels.SelectMany(trade => trade.Tags)),
            UnmatchedRowCount = unmatchedRowCount,
            UnmatchedSymbols = unmatchedSymbols,
        };
    }

    /// <summary>
    /// 取得使用者的一筆交易；不存在或不屬於該使用者時回傳 <c>null</c>。
    /// </summary>
    public async Task<TradeDto?> GetTradeAsync(long id, long userId, CancellationToken cancellationToken = default)
    {
        var trade = await _repository.GetByIdAsync(id, userId, cancellationToken);
        return trade is null ? null : ServiceMapper.ToDto(trade);
    }

    /// <summary>
    /// 更新指定交易：重新計算衍生欄位（僅限本人資料）。
    /// <para>
    /// <b>帳戶</b>：<see cref="SaveTradeInfo.AccountId"/> 留空（null／空白／不送）＝沿用原帳戶；
    /// 帶入不同的帳戶則視為搬移，且必須通過歸屬檢查——不是本人的帳戶與不存在的帳戶
    /// 一律回 <see cref="UpdateTradeOutcome.NotFound"/>，與「交易不存在」逐字相同，
    /// 避免這個端點變成帳戶存在性的 oracle。
    /// </para>
    /// <para>
    /// <b>筆記不需要任何處置</b>（逐筆交易筆記計畫 S2）：交易筆記（<c>trade_journals</c>）以
    /// <c>trade_id</c> 綁定交易（複合外鍵 <c>(user_id, trade_id)</c>），改帳戶／商品／日期都不動
    /// <c>trade_id</c> 與 <c>user_id</c>，筆記自動跟著這筆交易。舊的「鍵變更時搬移商品×日日記、
    /// 目標鍵已有日記回 409」已整段移除；凍結的 <c>journal_entries</c> 不再隨編輯移動
    /// （刪交易時靠 <c>source_journal_entry_id</c> 清除副本，不依賴鍵）。
    /// </para>
    /// </summary>
    public async Task<UpdateTradeResult> UpdateTradeAsync(
        long id,
        SaveTradeInfo info,
        CancellationToken cancellationToken = default)
    {
        var existing = await _repository.GetByIdAsync(id, info.UserId, cancellationToken);
        if (existing is null)
        {
            return NotFound();
        }

        // 空值＝沿用原帳戶（舊客戶端不送這個欄位，行為必須完全不變）。
        var targetAccountId = string.IsNullOrWhiteSpace(info.AccountId)
            ? existing.AccountId
            : info.AccountId.Trim();

        var accountChanged = string.Equals(targetAccountId, existing.AccountId, StringComparison.Ordinal) is false;
        if (accountChanged)
        {
            // 歸屬檢查沿用既有 AccountExistsAsync 模式（與 Create／Import 同一條路徑）。
            var owned = await _settingsRepository.AccountExistsAsync(targetAccountId, info.UserId, cancellationToken);
            if (owned is false)
            {
                return NotFound();
            }
        }

        var instrument = await FindInstrumentAsync(info.Sym, cancellationToken);
        var dataModel = BuildDataModel(info, instrument, existing);
        dataModel.Id = id;
        dataModel.UserId = info.UserId;
        dataModel.AccountId = targetAccountId;

        var affected = await _repository.UpdateAsync(dataModel, cancellationToken);

        // 讀到之後、更新之前被刪掉（或已不屬於此使用者）：照實回報找不到，不要假裝更新成功。
        return affected == 0 ? NotFound() : Success(dataModel);
    }

    /// <summary>
    /// 「找不到交易或目標帳戶」的更新結果（兩者刻意共用同一個回應，見
    /// <see cref="UpdateTradeOutcome.NotFound"/>）。
    /// </summary>
    private static UpdateTradeResult NotFound()
        => new() { Outcome = UpdateTradeOutcome.NotFound };

    /// <summary>
    /// 「更新成功」的結果，含更新後的交易。
    /// </summary>
    private UpdateTradeResult Success(TradeDataModel dataModel)
        => new()
        {
            Outcome = UpdateTradeOutcome.Success,
            Trade = ServiceMapper.ToDto(dataModel),
        };

    /// <summary>
    /// 刪除指定使用者的指定交易；有刪到列時回傳 <c>true</c>。
    /// </summary>
    /// <summary>
    /// 取得該使用者全部歷史的平均虧損（R 值的分母）與虧損筆數。
    /// <para>
    /// 本方法**不做任何計算**，只是把 Repository 的聚合結果轉成 Dto——R 本身由前端計算
    /// （後端不再儲存或推導每筆交易的 R）。這裡提供的是「全部歷史」這個範圍保證，
    /// 讓前端不必自己拼出完整資料集，也就不可能因為忘記而用到畫面上篩選過的那份。
    /// </para>
    /// </summary>
    public async Task<AverageLossDto> GetAverageLossAsync(long userId, CancellationToken cancellationToken = default)
    {
        var (averageLoss, losingTradeCount) = await _repository.GetAverageLossAsync(userId, cancellationToken);
        return new AverageLossDto
        {
            AverageLoss = averageLoss,
            LosingTradeCount = losingTradeCount,
        };
    }

    /// <summary>
    /// 刪除指定使用者的指定交易（連同其交易筆記與承接的凍結舊日記副本）。
    /// <para>
    /// <c>JournalDeleted</c> 取自 Repository 在同一 transaction、DELETE 之前查得的「這筆交易有沒有交易筆記」，
    /// **不是**凍結副本的清除列數——0029 之後新寫的筆記沒有副本，用列數會把「有筆記」誤報成 <c>false</c>。
    /// </para>
    /// </summary>
    public async Task<DeleteTradeResult> DeleteTradeAsync(long id, long userId, CancellationToken cancellationToken = default)
    {
        var (tradesDeleted, hadTradeJournal, _) = await _repository.DeleteWithJournalAsync(id, userId, cancellationToken);
        return new DeleteTradeResult
        {
            Deleted = tradesDeleted > 0,
            JournalDeleted = tradesDeleted > 0 && hadTradeJournal,
        };
    }

    /// <summary>
    /// 依商品代號查找規格（見 <see cref="MatchInstrument"/> 的正規化候選比對）；
    /// 查無規格時回傳 <c>null</c>（呼叫端 fallback 用價差防呆，但不得靜默）。
    /// </summary>
    private async Task<InstrumentDataModel?> FindInstrumentAsync(string sym, CancellationToken cancellationToken)
    {
        var lookup = await BuildInstrumentLookupAsync(cancellationToken);
        return MatchInstrument(lookup, sym);
    }

    /// <summary>
    /// 取得商品規格並依代號（不分大小寫）建索引。
    /// </summary>
    private async Task<Dictionary<string, InstrumentDataModel>> BuildInstrumentLookupAsync(CancellationToken cancellationToken)
    {
        var instruments = await _instrumentRepository.GetAllAsync(cancellationToken);
        return instruments.ToDictionary(i => i.Symbol, i => i, StringComparer.OrdinalIgnoreCase);
    }

    /// <summary>
    /// 依 <see cref="SymbolText.NormalizeCandidates"/> 產生的候選清單依序比對商品規格索引，
    /// 第一個對到的就回傳；全部落空回傳 <c>null</c>。
    /// <para>
    /// 真實券商匯出的期貨代號常帶合約月份／交易所前綴（<c>/MNQ</c>、<c>MNQ 09-26</c>、<c>MNQU6</c>），
    /// 精確比對（<c>sym.Trim()</c>）對這些寫法全部落空，會靜默把期貨當現貨算（point value = 1），
    /// 導致真實損益被靜默腰斬——這裡的候選比對就是為了堵住這個路徑。
    /// </para>
    /// </summary>
    private static InstrumentDataModel? MatchInstrument(
        IReadOnlyDictionary<string, InstrumentDataModel> lookup,
        string sym)
    {
        foreach (var candidate in SymbolText.NormalizeCandidates(sym))
        {
            if (lookup.TryGetValue(candidate, out var instrument))
            {
                return instrument;
            }
        }

        return null;
    }

    /// <summary>
    /// 只在需要自動計算時乘上點值和口數，明確淨額與保留舊值不經過這條路徑。
    /// </summary>
    private static decimal NetAmount(
        decimal difference, decimal pointValue, int quantity, decimal charges, int? rowIndex)
    {
        try
        {
            return difference * pointValue * quantity - charges;
        }
        catch (OverflowException ex)
        {
            throw new TradeAmountException(nameof(SaveTradeInfo.Pnl), rowIndex, ex);
        }
    }

    /// <summary>
    /// PostgreSQL numeric(18,2) 有十六位整數。捨入可能進位，須以最後要入帳的值檢查。
    /// </summary>
    private static decimal CheckedAmount(decimal amount, string field, int? rowIndex)
    {
        const decimal limit = 10_000_000_000_000_000m;
        var rounded = Math.Round(amount, 2, MidpointRounding.AwayFromZero);
        if (rounded is <= -limit or >= limit)
        {
            throw new TradeAmountException(field, rowIndex);
        }

        return rounded;
    }

    /// <summary>
    /// 由輸入資訊計算衍生欄位並組出 DataModel（不含 Id / UserId / AccountId）。
    /// 自動試算扣一次費用。券商或使用者明確提供的金額已是淨額，舊交易未改條件時保留帳載值。
    /// </summary>
    private static TradeDataModel BuildDataModel(
        SaveTradeInfo info, InstrumentDataModel? instrument, TradeDataModel? existing = null, int? rowIndex = null)
    {
        var side = info.Side == "Short" ? "Short" : "Long";
        var symbol = info.Sym.Trim().ToUpperInvariant();
        var sameTerms = existing is not null && info.RecalculatePnl is false
            && symbol == existing.Symbol && side == existing.Side && info.Qty == existing.Quantity
            && info.Entry == existing.EntryPrice && info.Exit == existing.ExitPrice;
        var keepAmounts = existing is not null && info.RecalculatePnl is false
            && info.Pnl == existing.Pnl && info.Charges == existing.Charges;
        // CSV 已標明損益來源時，缺費用代表原檔沒有紀錄，不能用今日商品規格回填。
        var charges = info.Charges ?? (sameTerms || keepAmounts ? existing!.Charges
            : info.PnlSource is not null ? null : instrument?.RoundTripFee * info.Qty);
        if (charges.HasValue)
        {
            charges = CheckedAmount(charges.Value, nameof(SaveTradeInfo.Charges), rowIndex);
        }

        var preserve = keepAmounts || (sameTerms && charges == existing!.Charges
            && (info.Pnl is null || info.Pnl == existing.Pnl));
        var priceDiff = side == "Long" ? info.Exit - info.Entry : info.Entry - info.Exit;
        var pnl = preserve ? existing!.Pnl
            : info.Pnl ?? NetAmount(priceDiff, instrument?.PointValue ?? 1m, info.Qty, charges ?? 0m, rowIndex);
        var source = preserve ? existing!.PnlSource
            : info.Pnl is null ? "calculated" : info.PnlSource ?? "provided";
        if (keepAmounts && sameTerms is false && source == "calculated")
        {
            source = "provided";
        }

        var openedAt = info.OpenedAt?.ToUniversalTime() ?? (info.ReplaceTimes ? null : existing?.OpenedAt);
        var closedAt = info.ClosedAt?.ToUniversalTime() ?? (info.ReplaceTimes ? null : existing?.ClosedAt);
        int? holdingMinutes = existing is not null && openedAt == existing.OpenedAt && closedAt == existing.ClosedAt
            ? existing.HoldingMinutes
            : openedAt.HasValue && closedAt.HasValue
                ? (int)Math.Round((closedAt.Value - openedAt.Value).TotalMinutes, MidpointRounding.AwayFromZero)
                : null;
        var tags = (info.Tags ?? existing?.Tags ?? []).Where(tag => string.IsNullOrWhiteSpace(tag) is false).ToArray();
        return new TradeDataModel
        {
            Symbol = symbol,
            Side = side,
            EntryPrice = info.Entry,
            ExitPrice = info.Exit,
            Quantity = info.Qty,
            Pnl = CheckedAmount(pnl, nameof(SaveTradeInfo.Pnl), rowIndex),
            PnlSource = source,
            TradedOn = info.TradedOn,
            HoldingMinutes = holdingMinutes,
            // SQL 不再寫入停損價。更新回應仍須與重新查詢時的歷史欄位一致。
            StopLoss = existing?.StopLoss,
            Tags = tags,
            // 備註正規化：去頭尾空白，全空白／空字串一律存 null。
            // 沿用 account_transactions.note 的既有慣例——「沒有備註」只保留**一種**表示法。
            // 未被編輯過的空輸入框送出的也是空字串，因此空字串無法可靠地代表「刻意清空」；
            // 若同時保留 null 與 ""，每個消費端（匯出／UI／報表）都得處理兩種等價狀態。
            Notes = string.IsNullOrWhiteSpace(info.Notes) ? null : info.Notes.Trim(),
            Charges = charges,
            OpenedAt = openedAt,
            ClosedAt = closedAt,
        };
    }
}
