using System.ComponentModel;
using System.Security.Claims;
using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Services.Instruments;
using Chi.TradeLog.Services.Settings;
using Chi.TradeLog.Services.Trades;
using FluentValidation;
using ModelContextProtocol;
using ModelContextProtocol.Server;

namespace Chi.TradeLog.Api.Mcp;

/// <summary>
/// Keel 的 MCP 工具（第一階段：帳戶、商品、查詢交易、新增交易、統計）。
/// 角色等同 Controller：身分一律取自驗證後的 <see cref="ClaimsPrincipal"/>（金鑰簽出的 <c>sub</c>），
/// 輸入走既有 Parameter 與 Validator，再交給 Service；不直接碰 SQL。
/// 全域 <c>DemoAccountWriteFilter</c> 只掛在 MVC，不涵蓋 MCP，所以寫入工具自行擋示範帳號。
/// </summary>
[McpServerToolType]
public class KeelTradeTools
{
    /// <summary>
    /// 查詢交易時單次最多回傳的筆數。
    /// </summary>
    public const int MaxListLimit = 500;

    /// <summary>
    /// 單次新增交易的上限（比網頁匯入的 5000 小，避免 AI 一次塞入過多錯誤資料）。
    /// </summary>
    public const int MaxCreateRows = 200;

    private const string DefaultTimeZone = "Asia/Taipei";

    private readonly ITradeStatsService _tradeStatsService;
    private readonly ITradeService _tradeService;
    private readonly ISettingsService _settingsService;
    private readonly IInstrumentService _instrumentService;
    private readonly IValidator<ImportTradesParameter> _importValidator;

    /// <summary>
    /// 建立 Keel 交易 MCP 工具。
    /// </summary>
    public KeelTradeTools(
        ITradeStatsService tradeStatsService,
        ITradeService tradeService,
        ISettingsService settingsService,
        IInstrumentService instrumentService,
        IValidator<ImportTradesParameter> importValidator)
    {
        _tradeStatsService = tradeStatsService;
        _tradeService = tradeService;
        _settingsService = settingsService;
        _instrumentService = instrumentService;
        _importValidator = importValidator;
    }

    /// <summary>
    /// 列出平台、帳戶與標籤清單。
    /// </summary>
    [McpServerTool(Name = "list_accounts", Title = "列出帳戶", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("列出使用者在 Keel 的交易平台與帳戶（含帳戶 ID、名稱、階段、狀態、是否封存），以及標籤清單。新增交易前先用它取得帳戶 ID。")]
    public async Task<object> ListAccountsAsync(ClaimsPrincipal? user, CancellationToken cancellationToken)
    {
        var userId = McpIdentity.RequireUserId(user);
        var settings = await _settingsService.GetSettingsAsync(userId, cancellationToken);
        return new
        {
            platforms = settings.Platforms.Select(platform => new
            {
                id = platform.Id,
                name = platform.Name,
                accounts = platform.Accounts.Select(account => new
                {
                    id = account.Id,
                    name = account.Name,
                    stage = account.Stage,
                    status = account.Status,
                    planSize = account.PlanSize,
                    archived = account.ArchivedAt is not null,
                }),
            }),
            tags = settings.Tags,
        };
    }

    /// <summary>
    /// 列出商品規格。
    /// </summary>
    [McpServerTool(Name = "list_instruments", Title = "列出商品規格", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("列出 Keel 認得的期貨商品規格：代號、名稱、每點價值（美元）、跳動單位、來回手續費。")]
    public async Task<object> ListInstrumentsAsync(ClaimsPrincipal? user, CancellationToken cancellationToken)
    {
        McpIdentity.RequireUserId(user);
        var instruments = await _instrumentService.GetInstrumentsAsync(cancellationToken);
        return instruments.Select(instrument => new
        {
            symbol = instrument.Symbol,
            name = instrument.Name,
            pointValue = instrument.PointValue,
            tickSize = instrument.TickSize,
            roundTripFee = instrument.RoundTripFee,
        });
    }

    /// <summary>
    /// 依條件查詢交易。
    /// </summary>
    [McpServerTool(Name = "list_trades", Title = "查詢交易", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("查詢交易紀錄，交易日新的在前。可依日期區間、帳戶、商品、方向、標籤篩選。rMultiple 是損益 ÷ 全部歷史平均虧損。")]
    public async Task<object> ListTradesAsync(
        ClaimsPrincipal? user,
        [Description("選填。起始交易日（含），YYYY-MM-DD。")] DateOnly? from = null,
        [Description("選填。結束交易日（含），YYYY-MM-DD。")] DateOnly? to = null,
        [Description("選填。帳戶 ID；不帶時查全部帳戶。")] string? accountId = null,
        [Description("選填。商品代號，例如 MNQ。")] string? symbol = null,
        [Description("選填。方向 Long 或 Short。")] string? side = null,
        [Description("選填。標籤。")] string? tag = null,
        [Description("選填。最多回傳幾筆，預設 50，上限 500。")] int limit = 50,
        CancellationToken cancellationToken = default)
    {
        var info = BuildFilter(McpIdentity.RequireUserId(user), from, to, accountId, symbol, side, tag);
        var trades = await _tradeStatsService.FindTradesAsync(info, cancellationToken);
        var averageLoss = (await _tradeService.GetAverageLossAsync(info.UserId, cancellationToken)).AverageLoss;
        var take = Math.Clamp(limit, 1, MaxListLimit);

        return new
        {
            totalMatched = trades.Count,
            returned = Math.Min(take, trades.Count),
            trades = trades.Take(take).Select(trade => ToOutput(trade, averageLoss)),
        };
    }

    /// <summary>
    /// 計算交易統計與紀律檢核。
    /// </summary>
    [McpServerTool(Name = "get_trade_stats", Title = "交易統計", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("計算交易統計：勝率、獲利因子、期望值、平均盈虧、盈虧比、最大回撤、連勝連敗、最佳最差交易日、R 值，"
                 + "並依商品、方向、星期、進場小時、標籤分組；若使用者設定了紀律規則，列出超過每日筆數上限的日子與虧損後過快再進場的交易。"
                 + "篩選條件同 list_trades。用它回答「這個月表現如何」「哪個時段最常虧」「有沒有報復性交易」等問題。")]
    public async Task<TradeStatsDto> GetTradeStatsAsync(
        ClaimsPrincipal? user,
        [Description("選填。起始交易日（含），YYYY-MM-DD。")] DateOnly? from = null,
        [Description("選填。結束交易日（含），YYYY-MM-DD。")] DateOnly? to = null,
        [Description("選填。帳戶 ID；不帶時統計全部帳戶。")] string? accountId = null,
        [Description("選填。商品代號。")] string? symbol = null,
        [Description("選填。方向 Long 或 Short。")] string? side = null,
        [Description("選填。標籤。")] string? tag = null,
        [Description("選填。進場小時分組使用的 IANA 時區，預設 Asia/Taipei；看美股盤中時段可用 America/New_York。")] string timeZone = DefaultTimeZone,
        CancellationToken cancellationToken = default)
    {
        var info = BuildFilter(McpIdentity.RequireUserId(user), from, to, accountId, symbol, side, tag);
        if (TimeZoneInfo.TryFindSystemTimeZoneById(timeZone, out var zone) is false)
        {
            throw new McpException($"不認得時區「{timeZone}」，請使用 IANA 名稱，例如 Asia/Taipei 或 America/New_York。");
        }

        return await _tradeStatsService.GetStatsAsync(info, zone, cancellationToken);
    }

    /// <summary>
    /// 一次新增多筆交易。
    /// </summary>
    [McpServerTool(Name = "create_trades", Title = "新增交易", ReadOnly = false, Destructive = false, Idempotent = true, OpenWorld = false)]
    [Description("新增一筆或多筆交易到 Keel（單次最多 200 筆）。適合把券商截圖、對帳單或口述整理成交易後寫入。"
                 + "先用 list_accounts 取得帳戶 ID。有券商報表的淨損益時務必填 pnl，不要自己用價差算。"
                 + "建議帶 requestId（UUID）：同一批資料因逾時重送時沿用同一個 requestId，就不會重複寫入。"
                 + "寫入前請先確認沒有已存在的同一筆交易（可用 list_trades 查當天）。")]
    public async Task<object> CreateTradesAsync(
        ClaimsPrincipal? user,
        [Description("預設寫入的帳戶 ID（list_accounts 的 accounts[].id）。")] string accountId,
        [Description("要新增的交易。")] McpTradeInput[] trades,
        [Description("選填。這一批的 UUID，重送同一批時沿用以避免重複。")] string? requestId = null,
        CancellationToken cancellationToken = default)
    {
        var userId = McpIdentity.RequireUserId(user);
        McpIdentity.RejectDemo(user!);
        McpIdentity.RequireWriteScope(user!);

        if (trades is null || trades.Length == 0)
        {
            throw new McpException("trades 不可為空。");
        }

        if (trades.Length > MaxCreateRows)
        {
            throw new McpException($"單次最多新增 {MaxCreateRows} 筆，請分批。");
        }

        Guid? parsedRequestId = null;
        if (string.IsNullOrWhiteSpace(requestId) is false)
        {
            if (Guid.TryParse(requestId, out var guid) is false || guid == Guid.Empty)
            {
                throw new McpException("requestId 必須是非空的 UUID。");
            }

            parsedRequestId = guid;
        }

        var parameter = new ImportTradesParameter
        {
            RequestId = parsedRequestId,
            AccountId = accountId?.Trim() ?? string.Empty,
            Trades = trades.Select(row => new ImportTradeRow
            {
                Sym = row.Symbol,
                Side = row.Side,
                Entry = row.Entry,
                Exit = row.Exit,
                Qty = row.Qty,
                Date = row.Date,
                Tags = row.Tags,
                Notes = row.Notes,
                Pnl = row.Pnl,
                Charges = row.Charges,
                OpenedAt = row.OpenedAt,
                ClosedAt = row.ClosedAt,
                DestinationAccountId = string.IsNullOrWhiteSpace(row.AccountId) ? null : row.AccountId.Trim(),
            }).ToList(),
        };

        var validation = await _importValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            var errors = validation.Errors.Select(error => $"{error.PropertyName}：{error.ErrorMessage}");
            throw new McpException("資料驗證失敗，沒有寫入任何交易：" + string.Join("；", errors));
        }

        var infos = parameter.Trades.Select(ApiMapper.ToInfo).ToList();
        var result = await _tradeService.ImportTradesAsync(userId, parameter.AccountId, infos, cancellationToken, parsedRequestId);
        if (result is null)
        {
            throw new McpException("找不到指定的帳戶（或帳戶不屬於你），沒有寫入任何交易。請先用 list_accounts 確認帳戶 ID。");
        }

        return new
        {
            imported = result.Imported,
            unmatchedSymbols = result.UnmatchedSymbols,
            unmatchedRowCount = result.UnmatchedRowCount,
            note = result.UnmatchedRowCount > 0
                ? "有商品代號對不到商品規格：這些交易沒有帶 pnl 時，損益以每點 1 美元試算，請確認或補上 pnl。"
                : null,
        };
    }

    private static object ToOutput(TradeDto trade, decimal? averageLoss) => new
    {
        id = trade.Id,
        accountId = trade.AccountId,
        date = trade.TradedOn,
        symbol = trade.Symbol,
        side = trade.Side,
        entry = trade.EntryPrice,
        exit = trade.ExitPrice,
        qty = trade.Quantity,
        pnl = trade.Pnl,
        pnlSource = trade.PnlSource,
        charges = trade.Charges,
        openedAt = trade.OpenedAt,
        closedAt = trade.ClosedAt,
        holdingMinutes = trade.HoldingMinutes,
        tags = trade.Tags,
        notes = trade.Notes,
        rMultiple = averageLoss is > 0 ? Math.Round(trade.Pnl / averageLoss.Value, 2, MidpointRounding.AwayFromZero) : (decimal?)null,
    };

    private static TradeFilterInfo BuildFilter(
        long userId, DateOnly? from, DateOnly? to, string? accountId, string? symbol, string? side, string? tag)
    {
        if (from is not null && to is not null && from > to)
        {
            throw new McpException("from 不可晚於 to。");
        }

        if (string.IsNullOrWhiteSpace(side) is false && side.Trim() is not ("Long" or "Short" or "long" or "short"))
        {
            throw new McpException("side 只能是 Long 或 Short。");
        }

        return new TradeFilterInfo
        {
            UserId = userId,
            From = from,
            To = to,
            AccountIds = string.IsNullOrWhiteSpace(accountId) ? [] : [accountId.Trim()],
            Symbol = string.IsNullOrWhiteSpace(symbol) ? null : symbol.Trim(),
            Side = string.IsNullOrWhiteSpace(side) ? null : side.Trim(),
            Tag = string.IsNullOrWhiteSpace(tag) ? null : tag.Trim(),
        };
    }
}
