using System.Globalization;
using System.Text.Json;
using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Common.Text;
using Chi.TradeLog.Services.DailySummary;
using Chi.TradeLog.Services.Journal;
using Chi.TradeLog.Services.Trades;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Services.AiWrites;

/// <summary>
/// AI 寫入的業務規則（見 docs/plans/2026-12-keel-mcp.md 第三階段）。
/// 本人決定：新增直接寫入；修改或覆蓋既有資料前先列出差異讓本人確認。
/// </summary>
public class AiWriteService : IAiWriteService
{
    /// <summary>
    /// 差異裡每段文字最多顯示的字數（只影響顯示，寫入的是完整內容）。
    /// </summary>
    public const int PreviewTextLimit = 1500;

    private readonly ITradeJournalService _journalService;
    private readonly IDailySummaryService _dailySummaryService;
    private readonly ITradeService _tradeService;
    private readonly TimeProvider _timeProvider;
    private readonly byte[] _key;

    /// <summary>
    /// 建立 AI 寫入 Service。確認碼金鑰由 JWT 簽章金鑰導出（用途分開）。
    /// </summary>
    public AiWriteService(
        ITradeJournalService journalService,
        IDailySummaryService dailySummaryService,
        ITradeService tradeService,
        IOptions<JwtOptions> jwtOptions,
        TimeProvider timeProvider)
    {
        _journalService = journalService;
        _dailySummaryService = dailySummaryService;
        _tradeService = tradeService;
        _timeProvider = timeProvider;
        _key = ConfirmationToken.DeriveKey(jwtOptions.Value.Key);
    }

    /// <summary>
    /// 寫入逐筆交易筆記。
    /// </summary>
    public async Task<AiWriteResultDto> SaveTradeJournalAsync(AiTradeJournalChangeInfo info, CancellationToken cancellationToken = default)
    {
        if (await _tradeService.GetTradeAsync(info.TradeId, info.UserId, cancellationToken) is null)
        {
            return new AiWriteResultDto { Status = AiWriteStatus.NotFound };
        }

        var current = await _journalService.GetAsync(info.UserId, info.TradeId, cancellationToken)
                      ?? new TradeJournalDto { TradeId = info.TradeId };
        var notes = MergeNotes(current.Notes, info.NotesText, info.ReplaceNotes);
        var emotions = info.Emotions is null ? current.Emotions : Distinct(info.Emotions);
        var mistakes = info.MistakesMade is null ? current.Mistakes : MergeMistakes(current.Mistakes, info.MistakesMade);

        var changes = new List<AiFieldChangeDto>();
        AddTextChange(changes, "notes", current.Notes, notes);
        AddChange(changes, "emotions", JoinOrNull(current.Emotions), JoinOrNull(emotions));
        AddChange(changes, "mistakes", CheckedOrNull(current.Mistakes), CheckedOrNull(mistakes));
        var warnings = ScreenshotWarnings(current.Notes, notes);

        var isEmpty = IsBlank(current.Notes) && current.Emotions.Count == 0 && current.Mistakes.All(item => item.Checked is false);
        var fingerprint = ConfirmationToken.Fingerprint(
            "trade-journal", info.UserId.ToString(CultureInfo.InvariantCulture), info.TradeId.ToString(CultureInfo.InvariantCulture),
            Serialize(current.Notes, current.Emotions, current.Mistakes), Serialize(notes, emotions, mistakes));

        return await DecideAsync(changes, warnings, isEmpty, info.ConfirmToken, fingerprint, async () =>
        {
            var saved = await _journalService.SaveAsync(new SaveTradeJournalInfo
            {
                UserId = info.UserId,
                TradeId = info.TradeId,
                Notes = notes,
                Emotions = emotions,
                Mistakes = mistakes,
            }, cancellationToken);
            return saved ? null : AiWriteStatus.NotFound;
        });
    }

    /// <summary>
    /// 寫入每日總結。
    /// </summary>
    public async Task<AiWriteResultDto> SaveDailySummaryAsync(AiDailySummaryChangeInfo info, CancellationToken cancellationToken = default)
    {
        var current = await _dailySummaryService.GetAsync(info.UserId, info.Date, cancellationToken)
                      ?? new DailySummaryDto { EntryDate = info.Date };
        var currentNotes = current.Notes ?? string.Empty;
        var notes = MergeNotes(currentNotes, info.NotesText, info.ReplaceNotes);
        var mood = info.Mood is null ? current.Mood : (string.IsNullOrWhiteSpace(info.Mood) ? null : info.Mood.Trim());

        var changes = new List<AiFieldChangeDto>();
        AddTextChange(changes, "notes", currentNotes, notes);
        AddChange(changes, "mood", current.Mood, mood);
        var warnings = ScreenshotWarnings(currentNotes, notes);

        var isEmpty = IsBlank(currentNotes) && string.IsNullOrWhiteSpace(current.Mood);
        var fingerprint = ConfirmationToken.Fingerprint(
            "daily-summary", info.UserId.ToString(CultureInfo.InvariantCulture), info.Date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            Serialize(currentNotes, current.Mood), Serialize(notes, mood));

        return await DecideAsync(changes, warnings, isEmpty, info.ConfirmToken, fingerprint, async () =>
        {
            await _dailySummaryService.SaveAsync(new SaveDailySummaryInfo
            {
                UserId = info.UserId,
                EntryDate = info.Date,
                Mood = mood,
                Notes = string.IsNullOrEmpty(notes) ? null : notes,
            }, cancellationToken);
            return null;
        });
    }

    /// <summary>
    /// 修改既有交易：一律先回差異，帶確認碼才寫入。
    /// </summary>
    public async Task<AiWriteResultDto> UpdateTradeAsync(AiTradeUpdateInfo info, CancellationToken cancellationToken = default)
    {
        var proposed = info.Trade;
        var existing = await _tradeService.GetTradeAsync(info.TradeId, proposed.UserId, cancellationToken);
        if (existing is null)
        {
            return new AiWriteResultDto { Status = AiWriteStatus.NotFound };
        }

        var targetAccount = string.IsNullOrWhiteSpace(proposed.AccountId) ? existing.AccountId : proposed.AccountId.Trim();
        var changes = new List<AiFieldChangeDto>();
        AddChange(changes, "accountId", existing.AccountId, targetAccount);
        AddChange(changes, "date", Date(existing.TradedOn), Date(proposed.TradedOn));
        AddChange(changes, "symbol", existing.Symbol, proposed.Sym.Trim().ToUpperInvariant());
        AddChange(changes, "side", existing.Side, proposed.Side == "Short" ? "Short" : "Long");
        AddChange(changes, "entry", Number(existing.EntryPrice), Number(proposed.Entry));
        AddChange(changes, "exit", Number(existing.ExitPrice), Number(proposed.Exit));
        AddChange(changes, "qty", Number(existing.Quantity), Number(proposed.Qty));
        AddChange(changes, "charges", Number(existing.Charges), Number(proposed.Charges));
        AddChange(changes, "tags", JoinOrNull(existing.Tags), JoinOrNull(proposed.Tags ?? existing.Tags));
        AddChange(changes, "notes", existing.Notes, string.IsNullOrWhiteSpace(proposed.Notes) ? null : proposed.Notes.Trim());
        AddChange(changes, "openedAt", Time(existing.OpenedAt), Time(proposed.OpenedAt ?? (proposed.ReplaceTimes ? null : existing.OpenedAt)));
        AddChange(changes, "closedAt", Time(existing.ClosedAt), Time(proposed.ClosedAt ?? (proposed.ReplaceTimes ? null : existing.ClosedAt)));
        if (proposed.RecalculatePnl)
        {
            AddChange(changes, "pnl", Number(existing.Pnl), "依新的價格、口數與商品規格重新計算");
        }
        else
        {
            AddChange(changes, "pnl", Number(existing.Pnl), Number(proposed.Pnl ?? existing.Pnl));
        }

        var warnings = new List<string>();
        var termsChanged = changes.Any(change => change.Field is "symbol" or "side" or "entry" or "exit" or "qty");
        if (termsChanged && proposed.RecalculatePnl is false && (proposed.Pnl is null || proposed.Pnl == existing.Pnl))
        {
            warnings.Add("價格、口數或商品改了，但損益會保留原值；要依新條件重算請設 recalculatePnl，或直接提供券商的 pnl。");
        }

        var fingerprint = ConfirmationToken.Fingerprint(
            "trade-update", proposed.UserId.ToString(CultureInfo.InvariantCulture), info.TradeId.ToString(CultureInfo.InvariantCulture),
            JsonSerializer.Serialize(existing), JsonSerializer.Serialize(proposed));

        TradeDto? updated = null;
        var result = await DecideAsync(changes, warnings, isEmpty: false, info.ConfirmToken, fingerprint, async () =>
        {
            var update = await _tradeService.UpdateTradeAsync(info.TradeId, proposed, cancellationToken);
            if (update.Outcome != UpdateTradeOutcome.Success)
            {
                return AiWriteStatus.NotFound;
            }

            updated = update.Trade;
            return null;
        });
        result.Trade = updated;
        return result;
    }

    /// <summary>
    /// 共用的決定流程：沒變 → Unchanged；空白紀錄 → 直接寫；修改既有 → 沒確認碼就回差異，確認碼有效才寫。
    /// <paramref name="write"/> 回傳 <c>null</c> 表示寫入成功，否則為失敗狀態。
    /// </summary>
    private async Task<AiWriteResultDto> DecideAsync(
        IReadOnlyList<AiFieldChangeDto> changes,
        IReadOnlyList<string> warnings,
        bool isEmpty,
        string? confirmToken,
        string fingerprint,
        Func<Task<AiWriteStatus?>> write)
    {
        if (changes.Count == 0)
        {
            return new AiWriteResultDto { Status = AiWriteStatus.Unchanged };
        }

        var now = _timeProvider.GetUtcNow();
        if (isEmpty is false)
        {
            if (string.IsNullOrWhiteSpace(confirmToken))
            {
                return new AiWriteResultDto
                {
                    Status = AiWriteStatus.NeedsConfirmation,
                    Changes = changes,
                    Warnings = warnings,
                    ConfirmToken = ConfirmationToken.Create(_key, fingerprint, now),
                };
            }

            if (ConfirmationToken.Verify(_key, confirmToken, fingerprint, now) is false)
            {
                return new AiWriteResultDto
                {
                    Status = AiWriteStatus.ConfirmationInvalid,
                    Changes = changes,
                    Warnings = warnings,
                    ConfirmToken = ConfirmationToken.Create(_key, fingerprint, now),
                };
            }
        }

        var failure = await write();
        return failure is { } status
            ? new AiWriteResultDto { Status = status }
            : new AiWriteResultDto { Status = AiWriteStatus.Written, Changes = changes, Warnings = warnings };
    }

    /// <summary>
    /// 合併筆記：沒給文字不變；取代＝只留新文字；接在後面＝既有 HTML（含截圖）加上新段落。
    /// </summary>
    private static string MergeNotes(string currentHtml, string? text, bool replace)
    {
        if (text is null)
        {
            return currentHtml;
        }

        var addition = HtmlText.FromPlainText(text);
        if (replace || IsBlank(currentHtml))
        {
            return addition;
        }

        return addition.Length == 0 ? currentHtml : currentHtml + addition;
    }

    /// <summary>
    /// 合併錯誤檢討：保留既有項目（依清單勾選或取消），清單裡新的項目加在後面並勾選。
    /// </summary>
    private static IReadOnlyList<Mistake> MergeMistakes(IReadOnlyList<Mistake> current, IReadOnlyList<string> made)
    {
        var labels = Distinct(made);
        var merged = current.Select(item => new Mistake { Label = item.Label, Checked = labels.Contains(item.Label) }).ToList();
        merged.AddRange(labels.Where(label => current.Any(item => item.Label == label) is false)
            .Select(label => new Mistake { Label = label, Checked = true }));
        return merged;
    }

    private static IReadOnlyList<string> Distinct(IEnumerable<string> values)
        => values.Select(value => value.Trim()).Where(value => value.Length > 0).Distinct(StringComparer.Ordinal).ToList();

    private static bool IsBlank(string? html)
        => HtmlText.ToReadableText(html).Length == 0 && HtmlText.CountScreenshots(html) == 0;

    private static List<string> ScreenshotWarnings(string? before, string after)
    {
        var removed = HtmlText.CountScreenshots(before) - HtmlText.CountScreenshots(after);
        return removed > 0 ? [$"這次修改會刪掉 {removed} 張截圖（取代整份筆記時截圖不會保留）。若要保留截圖，請改用接在後面。"] : [];
    }

    private static void AddTextChange(List<AiFieldChangeDto> changes, string field, string? beforeHtml, string afterHtml)
    {
        if (string.Equals(beforeHtml ?? string.Empty, afterHtml, StringComparison.Ordinal))
        {
            return;
        }

        changes.Add(new AiFieldChangeDto { Field = field, Before = Preview(beforeHtml), After = Preview(afterHtml) });
    }

    private static void AddChange(List<AiFieldChangeDto> changes, string field, string? before, string? after)
    {
        if (string.Equals(before, after, StringComparison.Ordinal) is false)
        {
            changes.Add(new AiFieldChangeDto { Field = field, Before = before, After = after });
        }
    }

    private static string? Preview(string? html)
    {
        var text = HtmlText.ToReadableText(html);
        if (text.Length == 0)
        {
            return null;
        }

        return text.Length <= PreviewTextLimit ? text : text[..PreviewTextLimit] + "…（以下省略）";
    }

    private static string? JoinOrNull(IEnumerable<string> values)
    {
        var joined = string.Join("、", values);
        return joined.Length == 0 ? null : joined;
    }

    private static string? CheckedOrNull(IEnumerable<Mistake> mistakes) => JoinOrNull(mistakes.Where(item => item.Checked).Select(item => item.Label));

    private static string Serialize(params object?[] values) => JsonSerializer.Serialize(values);

    private static string Date(DateOnly value) => value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static string? Number(decimal? value) => value?.ToString("0.########", CultureInfo.InvariantCulture);

    private static string? Number(int value) => value.ToString(CultureInfo.InvariantCulture);

    private static string? Time(DateTimeOffset? value) => value?.ToUniversalTime().ToString("yyyy-MM-dd HH:mm 'UTC'", CultureInfo.InvariantCulture);
}
