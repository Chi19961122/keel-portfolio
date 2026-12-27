using System.ComponentModel;
using System.Security.Claims;
using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Common.Text;
using Chi.TradeLog.Services.AiWrites;
using Chi.TradeLog.Services.DailySummary;
using Chi.TradeLog.Services.Journal;
using Chi.TradeLog.Services.Trades;
using FluentValidation;
using ModelContextProtocol;
using ModelContextProtocol.Server;

namespace Chi.TradeLog.Api.Mcp;

/// <summary>
/// Keel MCP 第三階段工具：讀寫逐筆交易筆記與每日總結、修改既有交易（見 docs/plans/2026-12-keel-mcp.md）。
/// 本人決定：寫進空白紀錄直接寫入；修改既有內容（含接在後面）與修改交易，第一次呼叫只回差異與確認碼，
/// 使用者同意後帶確認碼再呼叫才寫入。規則在 <see cref="IAiWriteService"/>，這裡只負責輸入整理與輸出格式。
/// </summary>
[McpServerToolType]
public class KeelJournalTools
{
    /// <summary>
    /// AI 單次寫入的筆記文字上限（字元）。
    /// </summary>
    public const int MaxNotesText = 100_000;

    private const int MaxLabels = 30;
    private const int MaxLabelLength = 80;
    private const int MaxMoodLength = 40;

    private const string ConfirmRule =
        "規則：寫進空白紀錄會直接存；若會改到既有內容，第一次呼叫不會寫入，只回 changes、warnings 與 confirmToken。"
        + "這時必須把每一項修改前後（與 warnings）給使用者看，使用者明確同意後，用完全相同的參數再呼叫一次並帶 confirmToken。"
        + "使用者沒有同意就絕不帶 confirmToken；不要自己猜測或沿用舊的確認碼。";

    private readonly ITradeJournalService _journalService;
    private readonly IDailySummaryService _dailySummaryService;
    private readonly ITradeService _tradeService;
    private readonly IAiWriteService _aiWriteService;
    private readonly IValidator<UpdateTradeParameter> _updateValidator;

    /// <summary>
    /// 建立 Keel 筆記與修改 MCP 工具。
    /// </summary>
    public KeelJournalTools(
        ITradeJournalService journalService,
        IDailySummaryService dailySummaryService,
        ITradeService tradeService,
        IAiWriteService aiWriteService,
        IValidator<UpdateTradeParameter> updateValidator)
    {
        _journalService = journalService;
        _dailySummaryService = dailySummaryService;
        _tradeService = tradeService;
        _aiWriteService = aiWriteService;
        _updateValidator = updateValidator;
    }

    /// <summary>
    /// 讀取一筆交易的筆記。
    /// </summary>
    [McpServerTool(Name = "get_trade_journal", Title = "讀取交易筆記", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("讀取一筆交易的筆記（純文字，截圖以 [截圖] 表示）、情緒標籤與錯誤檢討清單。tradeId 來自 list_trades。")]
    public async Task<object> GetTradeJournalAsync(
        ClaimsPrincipal? user,
        [Description("交易 ID（list_trades 的 trades[].id）。")] long tradeId,
        CancellationToken cancellationToken = default)
    {
        var userId = McpIdentity.RequireUserId(user);
        var trade = await _tradeService.GetTradeAsync(tradeId, userId, cancellationToken)
                    ?? throw new McpException("找不到這筆交易（或不屬於你）。請先用 list_trades 確認 tradeId。");
        var journal = await _journalService.GetAsync(userId, tradeId, cancellationToken);
        return new
        {
            tradeId,
            trade = new { date = trade.TradedOn, symbol = trade.Symbol, side = trade.Side, pnl = trade.Pnl, accountId = trade.AccountId },
            hasJournal = journal is not null,
            notes = HtmlText.ToReadableText(journal?.Notes),
            screenshots = HtmlText.CountScreenshots(journal?.Notes),
            emotions = journal?.Emotions ?? [],
            mistakes = (journal?.Mistakes ?? []).Select(item => new { label = item.Label, made = item.Checked }),
        };
    }

    /// <summary>
    /// 讀取某天的每日總結。
    /// </summary>
    [McpServerTool(Name = "get_daily_summary", Title = "讀取每日總結", ReadOnly = true, Idempotent = true, OpenWorld = false)]
    [Description("讀取某一天的每日總結（純文字，截圖以 [截圖] 表示）與當日情緒。")]
    public async Task<object> GetDailySummaryAsync(
        ClaimsPrincipal? user,
        [Description("日期，YYYY-MM-DD。")] DateOnly date,
        CancellationToken cancellationToken = default)
    {
        var userId = McpIdentity.RequireUserId(user);
        var summary = await _dailySummaryService.GetAsync(userId, date, cancellationToken);
        return new
        {
            date,
            hasSummary = summary is not null,
            mood = summary?.Mood,
            notes = HtmlText.ToReadableText(summary?.Notes),
            screenshots = HtmlText.CountScreenshots(summary?.Notes),
        };
    }

    /// <summary>
    /// 寫入一筆交易的筆記、情緒與錯誤檢討。
    /// </summary>
    [McpServerTool(Name = "upsert_trade_journal", Title = "寫入交易筆記", ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("寫入一筆交易的筆記（逐筆檢討）、情緒標籤與錯誤檢討。只給要改的欄位，沒給的不變。" + ConfirmRule
                 + "筆記用純文字，空行分段；預設 mode=append 接在既有筆記後面（保留截圖），mode=replace 取代整份筆記（截圖會被刪掉）。"
                 + "情緒建議用 Calm、Patient、Greedy、Fearful、FOMO、Confident，也可自訂。")]
    public async Task<object> UpsertTradeJournalAsync(
        ClaimsPrincipal? user,
        [Description("交易 ID（list_trades 的 trades[].id）。")] long tradeId,
        [Description("選填。筆記純文字。")] string? notes = null,
        [Description("選填。append（預設，接在後面）或 replace（取代整份）。")] string mode = "append",
        [Description("選填。情緒標籤的完整清單（會取代原清單）。")] string[]? emotions = null,
        [Description("選填。這筆交易犯了的錯誤（完整清單），例如「追高進場」「部位過大」；既有項目會依此勾選或取消。")] string[]? mistakes = null,
        [Description("選填。只有在使用者看過差異並同意後，才帶上一次回傳的 confirmToken。")] string? confirmToken = null,
        CancellationToken cancellationToken = default)
    {
        var userId = RequireWriter(user);
        CheckNotes(notes);
        CheckLabels(emotions, "emotions");
        CheckLabels(mistakes, "mistakes");

        var result = await _aiWriteService.SaveTradeJournalAsync(new AiTradeJournalChangeInfo
        {
            UserId = userId,
            TradeId = tradeId,
            NotesText = notes,
            ReplaceNotes = ParseMode(mode),
            Emotions = emotions,
            MistakesMade = mistakes,
            ConfirmToken = confirmToken,
        }, cancellationToken);
        return ToOutput(result, "找不到這筆交易（或不屬於你）。請先用 list_trades 確認 tradeId。");
    }

    /// <summary>
    /// 寫入某天的每日總結與情緒。
    /// </summary>
    [McpServerTool(Name = "upsert_daily_summary", Title = "寫入每日總結", ReadOnly = false, Destructive = false, Idempotent = false, OpenWorld = false)]
    [Description("寫入某一天的每日總結與當日情緒。只給要改的欄位，沒給的不變。" + ConfirmRule
                 + "總結用純文字，空行分段；預設 mode=append 接在既有總結後面（保留截圖），mode=replace 取代整份（截圖會被刪掉）。"
                 + "情緒建議用 Calm、Patient、Greedy、Fearful、FOMO、Confident；空字串表示清除。")]
    public async Task<object> UpsertDailySummaryAsync(
        ClaimsPrincipal? user,
        [Description("日期，YYYY-MM-DD。")] DateOnly date,
        [Description("選填。總結純文字。")] string? notes = null,
        [Description("選填。append（預設，接在後面）或 replace（取代整份）。")] string mode = "append",
        [Description("選填。當日情緒；空字串表示清除。")] string? mood = null,
        [Description("選填。只有在使用者看過差異並同意後，才帶上一次回傳的 confirmToken。")] string? confirmToken = null,
        CancellationToken cancellationToken = default)
    {
        var userId = RequireWriter(user);
        CheckNotes(notes);
        if (mood is { Length: > MaxMoodLength })
        {
            throw new McpException($"mood 不可超過 {MaxMoodLength} 字。");
        }

        var result = await _aiWriteService.SaveDailySummaryAsync(new AiDailySummaryChangeInfo
        {
            UserId = userId,
            Date = date,
            NotesText = notes,
            ReplaceNotes = ParseMode(mode),
            Mood = mood,
            ConfirmToken = confirmToken,
        }, cancellationToken);
        return ToOutput(result, "找不到這一天的總結。");
    }

    /// <summary>
    /// 修改既有交易（一律先回差異，使用者同意後帶確認碼才寫入）。
    /// </summary>
    [McpServerTool(Name = "update_trade", Title = "修改交易", ReadOnly = false, Destructive = true, Idempotent = false, OpenWorld = false)]
    [Description("修改一筆既有交易。只給要改的欄位，沒給的沿用原值。第一次呼叫一定不會寫入，只回每個欄位修改前後的 changes 與 confirmToken；"
                 + "必須把差異給使用者看，使用者明確同意後，用完全相同的參數再呼叫一次並帶 confirmToken。使用者沒同意就絕不帶 confirmToken。"
                 + "改了價格、口數或商品時損益預設保留原值：有券商報表的淨損益請直接給 pnl，否則設 recalculatePnl=true 依新條件重算。")]
    public async Task<object> UpdateTradeAsync(
        ClaimsPrincipal? user,
        [Description("交易 ID（list_trades 的 trades[].id）。")] long tradeId,
        [Description("選填。交易日，YYYY-MM-DD。")] DateOnly? date = null,
        [Description("選填。商品代號。")] string? symbol = null,
        [Description("選填。方向 Long 或 Short。")] string? side = null,
        [Description("選填。進場價。")] decimal? entry = null,
        [Description("選填。出場價。")] decimal? exit = null,
        [Description("選填。口數。")] int? qty = null,
        [Description("選填。券商報表的淨損益（美元，已扣費）。")] decimal? pnl = null,
        [Description("選填。手續費等費用（美元）。")] decimal? charges = null,
        [Description("選填。標籤完整清單（會取代原清單）。")] string[]? tags = null,
        [Description("選填。交易的簡短備註（200 字內；長篇檢討請用 upsert_trade_journal）。")] string? notes = null,
        [Description("選填。搬到另一個帳戶的 ID。")] string? accountId = null,
        [Description("選填。進場時間（ISO 8601，含時區）。")] DateTimeOffset? openedAt = null,
        [Description("選填。出場時間（ISO 8601，含時區）。")] DateTimeOffset? closedAt = null,
        [Description("選填。true＝依新的價格、口數與商品規格重算損益。")] bool recalculatePnl = false,
        [Description("選填。只有在使用者看過差異並同意後，才帶上一次回傳的 confirmToken。")] string? confirmToken = null,
        CancellationToken cancellationToken = default)
    {
        var userId = RequireWriter(user);
        var existing = await _tradeService.GetTradeAsync(tradeId, userId, cancellationToken)
                       ?? throw new McpException("找不到這筆交易（或不屬於你）。請先用 list_trades 確認 tradeId。");
        if (recalculatePnl && pnl is not null)
        {
            throw new McpException("pnl 與 recalculatePnl 只能擇一：有券商淨損益就給 pnl，否則才重算。");
        }

        var parameter = new UpdateTradeParameter
        {
            AccountId = accountId,
            Sym = symbol ?? existing.Symbol,
            Side = NormalizeSide(side) ?? existing.Side,
            Entry = entry ?? existing.EntryPrice,
            Exit = exit ?? existing.ExitPrice,
            Qty = qty ?? existing.Quantity,
            Date = date ?? existing.TradedOn,
            Tags = tags ?? existing.Tags.ToArray(),
            Notes = notes ?? existing.Notes,
            // 沒給 pnl 時保留原損益（除非要求重算），避免改了價格就默默改掉券商報表的淨損益。
            Pnl = recalculatePnl ? null : pnl ?? existing.Pnl,
            Charges = charges ?? (recalculatePnl ? null : existing.Charges),
            OpenedAt = openedAt ?? existing.OpenedAt,
            ClosedAt = closedAt ?? existing.ClosedAt,
            RecalculatePnl = recalculatePnl,
        };

        var validation = await _updateValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            var errors = validation.Errors.Select(error => $"{error.PropertyName}：{error.ErrorMessage}");
            throw new McpException("資料驗證失敗，沒有修改交易：" + string.Join("；", errors));
        }

        var info = ApiMapper.ToInfo(parameter);
        info.UserId = userId;
        info.AccountId = parameter.AccountId ?? string.Empty;
        info.RecalculatePnl = recalculatePnl;

        var result = await _aiWriteService.UpdateTradeAsync(new AiTradeUpdateInfo
        {
            TradeId = tradeId,
            Trade = info,
            ConfirmToken = confirmToken,
        }, cancellationToken);
        return ToOutput(result, "找不到這筆交易或目標帳戶（或不屬於你），沒有修改。");
    }

    private static long RequireWriter(ClaimsPrincipal? user)
    {
        var userId = McpIdentity.RequireUserId(user);
        McpIdentity.RejectDemo(user!);
        McpIdentity.RequireWriteScope(user!);
        return userId;
    }

    private static bool ParseMode(string? mode) => mode?.Trim().ToLowerInvariant() switch
    {
        null or "" or "append" => false,
        "replace" => true,
        _ => throw new McpException("mode 只能是 append 或 replace。"),
    };

    private static string? NormalizeSide(string? side) => side?.Trim().ToLowerInvariant() switch
    {
        null or "" => null,
        "long" => "Long",
        "short" => "Short",
        _ => throw new McpException("side 只能是 Long 或 Short。"),
    };

    private static void CheckNotes(string? notes)
    {
        if (notes is { Length: > MaxNotesText })
        {
            throw new McpException($"筆記單次最多 {MaxNotesText} 字，請分次寫入。");
        }
    }

    private static void CheckLabels(string[]? labels, string field)
    {
        if (labels is null)
        {
            return;
        }

        if (labels.Length > MaxLabels || labels.Any(label => label is null || label.Length > MaxLabelLength))
        {
            throw new McpException($"{field} 最多 {MaxLabels} 項，每項不超過 {MaxLabelLength} 字。");
        }
    }

    private static object ToOutput(AiWriteResultDto result, string notFoundMessage)
    {
        if (result.Status == AiWriteStatus.NotFound)
        {
            throw new McpException(notFoundMessage);
        }

        return new
        {
            status = result.Status switch
            {
                AiWriteStatus.Written => "written",
                AiWriteStatus.NeedsConfirmation => "needs_confirmation",
                AiWriteStatus.ConfirmationInvalid => "confirmation_invalid",
                _ => "unchanged",
            },
            written = result.Status == AiWriteStatus.Written,
            changes = result.Changes.Select(change => new { field = change.Field, before = change.Before, after = change.After }),
            warnings = result.Warnings,
            confirmToken = result.ConfirmToken,
            nextStep = result.Status switch
            {
                AiWriteStatus.NeedsConfirmation =>
                    "尚未寫入。請把 changes 每一項的修改前後與 warnings 給使用者看；使用者明確同意後，用完全相同的參數再呼叫一次並帶這個 confirmToken。",
                AiWriteStatus.ConfirmationInvalid =>
                    "尚未寫入：確認碼無效、已過期，或內容在預覽後被改過。請把這次的 changes 重新給使用者確認，同意後再帶新的 confirmToken 呼叫。",
                AiWriteStatus.Unchanged => "內容和現在相同，沒有寫入。",
                _ => null,
            },
            trade = result.Trade is null ? null : new
            {
                id = result.Trade.Id,
                accountId = result.Trade.AccountId,
                date = result.Trade.TradedOn,
                symbol = result.Trade.Symbol,
                side = result.Trade.Side,
                entry = result.Trade.EntryPrice,
                exit = result.Trade.ExitPrice,
                qty = result.Trade.Quantity,
                pnl = result.Trade.Pnl,
                pnlSource = result.Trade.PnlSource,
                charges = result.Trade.Charges,
                tags = result.Trade.Tags,
            },
        };
    }
}
