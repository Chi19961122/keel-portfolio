using System.Globalization;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Common.Text;
using Chi.TradeLog.Repositories.DailySummary;
using Chi.TradeLog.Services.Mapping;
using Chi.TradeLog.Services.Sanitization;

namespace Chi.TradeLog.Services.DailySummary;

/// <summary>
/// 每日總結 Service 實作。負責清單項目的筆記純文字摘要計算（去 HTML tag、截 140 字）。
/// </summary>
public class DailySummaryService : IDailySummaryService
{
    private readonly IDailySummaryRepository _repository;
    private readonly INotesSanitizer _notesSanitizer;

    /// <summary>
    /// 建立每日總結 Service。
    /// </summary>
    public DailySummaryService(IDailySummaryRepository repository, INotesSanitizer notesSanitizer)
    {
        _repository = repository;
        _notesSanitizer = notesSanitizer;
    }

    /// <summary>
    /// 一次讀出所有完整總結，避免用截斷的清單摘要備份。
    /// </summary>
    public async Task<IReadOnlyList<DailySummaryDto>> GetForExportAsync(
        long userId, CancellationToken cancellationToken = default)
    {
        var rows = await _repository.GetAllByUserAsync(userId, cancellationToken);
        return rows.Select(ServiceMapper.ToDto).ToArray();
    }

    /// <summary>
    /// 取得指定使用者的全部每日總結清單；notes 於伺服器端轉為純文字摘要，不回整包 HTML。
    /// </summary>
    public async Task<IReadOnlyList<DailySummaryListItemDto>> GetAllAsync(
        long userId, CancellationToken cancellationToken = default)
    {
        var rows = await _repository.GetAllByUserAsync(userId, cancellationToken);
        return rows
            .Select(data => new DailySummaryListItemDto
            {
                EntryDate = data.EntryDate,
                Mood = data.Mood,
                ScreenshotCount = HtmlText.CountScreenshots(data.Notes),
                NoteSnippet = HtmlText.ToSnippet(data.Notes, out var truncated),
                NoteTruncated = truncated,
            })
            .ToList();
    }

    /// <summary>
    /// 依使用者/日期取得單日完整總結；找不到時回傳 <c>null</c>。
    /// </summary>
    public async Task<DailySummaryDto?> GetAsync(
        long userId, DateOnly date, CancellationToken cancellationToken = default)
    {
        var data = await _repository.GetAsync(userId, date, cancellationToken);
        return data is null ? null : ServiceMapper.ToDto(data);
    }

    /// <summary>
    /// 儲存單日總結（upsert，寫入帶入使用者範圍）。
    /// notes 於寫入前消毒；此處是縱深防線，真正保護既有髒資料的是前端 render 前的消毒。
    /// </summary>
    public async Task SaveAsync(SaveDailySummaryInfo info, CancellationToken cancellationToken = default)
    {
        var data = new DailySummaryDataModel
        {
            UserId = info.UserId,
            EntryDate = info.EntryDate,
            Mood = info.Mood,
            Notes = _notesSanitizer.Sanitize(info.Notes),
        };
        await _repository.UpsertAsync(data, cancellationToken);
    }

    /// <summary>
    /// 取得登入者超過摘要長度的每日總結純文字，鍵為日期，包含沒有交易的日子。
    /// </summary>
    public async Task<IReadOnlyDictionary<string, string>> GetSearchTextAsync(
        long userId, CancellationToken cancellationToken = default)
    {
        var rows = await _repository.GetAllByUserAsync(userId, cancellationToken);
        var result = new Dictionary<string, string>();
        foreach (var row in rows)
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (HtmlText.LongNoteText(row.Notes) is { } text)
            {
                result[row.EntryDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)] = text;
            }
        }
        return result;
    }
}
