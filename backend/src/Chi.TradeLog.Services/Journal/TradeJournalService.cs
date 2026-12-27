using System.Globalization;
using System.Text.Json;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Common.Text;
using Chi.TradeLog.Repositories.Journal;
using Chi.TradeLog.Services.Sanitization;

namespace Chi.TradeLog.Services.Journal;

/// <summary>
/// 逐筆交易筆記 Service 實作。負責 notes 消毒與 <c>mistakes</c> 於 JSON 字串與物件清單間的轉換。
/// <para>
/// <b>歸屬檢查不在這裡另做</b>：Repository 以單一語句同時比對 <c>trade_id</c> 與 <c>user_id</c>
/// 完成讀取／寫入，「不存在」與「別人的」在任何一層都不被區分。在 Service 先查交易存在再寫入，
/// 等於重新引入兩段式查詢的 oracle 與競態（計畫設計 4 明文禁止）。
/// </para>
/// </summary>
public class TradeJournalService : ITradeJournalService
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly ITradeJournalRepository _repository;
    private readonly INotesSanitizer _notesSanitizer;

    /// <summary>
    /// 建立逐筆交易筆記 Service。
    /// </summary>
    public TradeJournalService(ITradeJournalRepository repository, INotesSanitizer notesSanitizer)
    {
        _repository = repository;
        _notesSanitizer = notesSanitizer;
    }

    /// <summary>
    /// 取得指定交易的筆記，並將 mistakes JSON 反序列化為清單；查無（含不屬於該使用者）回傳 <c>null</c>。
    /// </summary>
    public async Task<TradeJournalDto?> GetAsync(long userId, long tradeId, CancellationToken cancellationToken = default)
    {
        var condition = new TradeJournalCondition { UserId = userId, TradeId = tradeId };
        var data = await _repository.GetAsync(condition, cancellationToken);
        if (data is null)
        {
            return null;
        }

        return new TradeJournalDto
        {
            TradeId = data.TradeId,
            Notes = data.Notes,
            Emotions = data.Emotions,
            Mistakes = DeserializeMistakes(data.Mistakes),
        };
    }

    /// <summary>
    /// 儲存指定交易的筆記：notes 先消毒、mistakes 序列化為 JSON，再 upsert。
    /// 影響 0 列（交易不存在或不屬於該使用者）回傳 <c>false</c>，由 Controller 回 404。
    /// <para>
    /// 消毒是縱深防線（ENGINEERING_SYSTEM 2.5）；前端 render 前仍必須再消毒一次。
    /// </para>
    /// </summary>
    public async Task<bool> SaveAsync(SaveTradeJournalInfo info, CancellationToken cancellationToken = default)
    {
        var data = new TradeJournalDataModel
        {
            UserId = info.UserId,
            TradeId = info.TradeId,
            Notes = _notesSanitizer.Sanitize(info.Notes),
            Emotions = info.Emotions.ToArray(),
            Mistakes = JsonSerializer.Serialize(info.Mistakes, JsonOptions),
        };

        var affected = await _repository.UpsertAsync(data, cancellationToken);
        return affected > 0;
    }

    /// <summary>
    /// 取得指定使用者的全部交易筆記；<paramref name="includeNotes"/> 為 <c>false</c> 時 notes 回空字串，
    /// 摘要（<c>NoteSnippet</c>）一律計算。
    /// </summary>
    public async Task<IReadOnlyList<TradeJournalSummaryDto>> GetAllAsync(
        long userId, bool includeNotes = false, CancellationToken cancellationToken = default)
    {
        var rows = await _repository.GetAllByUserAsync(userId, cancellationToken);
        return rows
            .Select(row => new TradeJournalSummaryDto
            {
                TradeId = row.TradeId,
                AccountId = row.AccountId,
                Symbol = row.Symbol,
                Date = row.TradedOn,
                Notes = includeNotes ? row.Notes : string.Empty,
                NoteSnippet = HtmlText.ToSnippet(row.Notes, out var truncated),
                NoteTruncated = truncated,
                ScreenshotCount = HtmlText.CountScreenshots(row.Notes),
                Emotions = row.Emotions,
                Mistakes = DeserializeMistakes(row.Mistakes),
            })
            .ToList();
    }

    /// <summary>
    /// 將 mistakes 的 JSON 字串反序列化為清單（空字串回傳空清單）。
    /// </summary>
    private static IReadOnlyList<Mistake> DeserializeMistakes(string json)
    {
        if (string.IsNullOrWhiteSpace(json))
        {
            return [];
        }
        return JsonSerializer.Deserialize<List<Mistake>>(json, JsonOptions) ?? [];
    }

    /// <summary>
    /// 依目前登入者和所選帳戶取得長文，鍵為交易 ID。
    /// </summary>
    public async Task<IReadOnlyDictionary<string, string>> GetSearchTextAsync(
        TradeQueryInfo info, CancellationToken cancellationToken = default)
    {
        var accounts = info.AccountIds.ToHashSet(StringComparer.Ordinal);
        var rows = await _repository.GetAllByUserAsync(info.UserId, cancellationToken);
        var result = new Dictionary<string, string>();
        foreach (var row in rows)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (accounts.Contains(row.AccountId) && HtmlText.LongNoteText(row.Notes) is { } text)
            {
                result[row.TradeId.ToString(CultureInfo.InvariantCulture)] = text;
            }
        }
        return result;
    }
}
