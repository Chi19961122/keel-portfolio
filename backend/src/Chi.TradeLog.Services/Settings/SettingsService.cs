using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Repositories.AccountTransactions;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Repositories.Trades;
using Microsoft.Extensions.Logging;

namespace Chi.TradeLog.Services.Settings;

/// <summary>
/// 設定 Service 實作。組出彙總設定，並處理平台/帳戶/標籤的維護與 id 產生；
/// 所有操作皆以使用者為範圍（多租戶隔離）。
/// </summary>
public class SettingsService : ISettingsService
{
    private readonly ISettingsRepository _repository;
    private readonly IAccountTransactionRepository _transactionRepository;
    private readonly ITradeRepository _tradeRepository;
    private readonly ILogger<SettingsService> _logger;

    /// <summary>
    /// 建立設定 Service。
    /// </summary>
    public SettingsService(
        ISettingsRepository repository,
        IAccountTransactionRepository transactionRepository,
        ITradeRepository tradeRepository,
        ILogger<SettingsService> logger)
    {
        _repository = repository;
        _transactionRepository = transactionRepository;
        _tradeRepository = tradeRepository;
        _logger = logger;
    }

    /// <summary>
    /// 取得指定使用者的彙總設定：把帳戶依平台分組，並帶入標籤。
    /// </summary>
    public async Task<SettingsDto> GetSettingsAsync(long userId, CancellationToken cancellationToken = default)
    {
        var platforms = await _repository.GetPlatformsAsync(userId, cancellationToken);
        var accounts = await _repository.GetAccountsAsync(userId, cancellationToken);
        var tags = await _repository.GetTagsAsync(userId, cancellationToken);

        var accountsByPlatform = accounts
            .GroupBy(account => account.PlatformId)
            .ToDictionary(group => group.Key, group => group.ToList());

        var platformDtos = platforms.Select(platform => new PlatformDto
        {
            Id = platform.Id,
            Name = platform.Name,
            Accounts = accountsByPlatform.TryGetValue(platform.Id, out var list)
                ? list.Select(ToAccountDto).ToList()
                : [],
        }).ToList();

        return new SettingsDto
        {
            Platforms = platformDtos,
            Tags = tags,
        };
    }

    /// <summary>
    /// 取得指定使用者的紀律規則 JSON；未設定時回傳 <c>null</c>。
    /// </summary>
    public async Task<string?> GetDisciplineRulesAsync(long userId, CancellationToken cancellationToken = default)
    {
        return await _repository.GetDisciplineRulesAsync(userId, cancellationToken);
    }

    /// <summary>
    /// 儲存指定使用者的紀律規則 JSON。
    /// </summary>
    public async Task SaveDisciplineRulesAsync(long userId, string rulesJson, CancellationToken cancellationToken = default)
    {
        await _repository.UpdateDisciplineRulesAsync(userId, rulesJson, cancellationToken);
    }

    /// <summary>
    /// 為指定使用者新增平台：產生新 id 並寫入，回傳含空帳戶清單的平台。
    /// </summary>
    public async Task<PlatformDto> CreatePlatformAsync(long userId, CreatePlatformInfo info, CancellationToken cancellationToken = default)
    {
        var platform = new PlatformDataModel { UserId = userId, Id = NewId("p"), Name = info.Name.Trim() };
        await _repository.InsertPlatformAsync(platform, cancellationToken);
        return new PlatformDto { Id = platform.Id, Name = platform.Name, Accounts = [] };
    }

    /// <summary>
    /// 刪除指定使用者的平台。
    /// <para>
    /// 刪除保護：platforms→accounts 為 CASCADE，刪平台會連鎖刪掉底下帳戶，
    /// 因此先查「該平台底下任一帳戶是否有資金帳本流水／交易」，有則分別回
    /// <see cref="DeleteResult.HasTransactions"/>／<see cref="DeleteResult.HasTrades"/>
    /// （Controller 轉 409），不靜默刪金流、也不留下 UI 查不到的懸掛交易。
    /// </para>
    /// <para>
    /// 交易那道檢查同時是 <c>fk_trades_account</c>（Migration 0027）的前置閘門：
    /// 若讓帶交易的平台刪下去，CASCADE 掉的帳戶會讓交易懸空，外鍵會擋——
    /// 使用者看到的是 500，不是「請先刪交易」。
    /// </para>
    /// <para>
    /// <b>日記則是連帶刪除，不是擋下</b>（與交易的處置刻意不同）：走到刪除這一步時，
    /// 底下帳戶已保證沒有任何交易，所以殘留的日記必然是「沒有交易的鍵」——
    /// 舊日記端點（<c>PUT /api/journal</c>，已於逐筆交易筆記計畫 S3 移除）只驗帳戶歸屬、
    /// 不要求該鍵有交易，所以凍結表 <c>journal_entries</c>／legacy 裡可能留有無交易帳戶的歷史日記，
    /// 那些日記在帳戶消失後 UI 完全不可達。刪平台是使用者明確的
    /// 破壞性操作，一併收走是一致的語意；留著才是無聲的資料垃圾。連帶刪除的則數會寫進 log。
    /// </para>
    /// </summary>
    public async Task<DeleteResult> DeletePlatformAsync(long userId, string id, CancellationToken cancellationToken = default)
    {
        var hasTransactions = await _transactionRepository.ExistsForPlatformAsync(userId, id, cancellationToken);
        if (hasTransactions)
        {
            return DeleteResult.HasTransactions;
        }

        var hasTrades = await _tradeRepository.ExistsForPlatformAsync(userId, id, cancellationToken);
        if (hasTrades)
        {
            return DeleteResult.HasTrades;
        }

        var (platformsDeleted, journalsDeleted) =
            await _repository.DeletePlatformWithJournalsAsync(id, userId, cancellationToken);

        if (journalsDeleted > 0)
        {
            // 204 沒有 body 可以帶這個數字，所以留在 log：連帶刪除是破壞性動作，
            // 事後要追「使用者的日記為什麼不見了」時，這是唯一的線索。
            _logger.LogInformation(
                "刪除平台 {PlatformId}（使用者 {UserId}）連帶刪除了 {JournalCount} 則無交易帳戶的日記。",
                id, userId, journalsDeleted);
        }

        return platformsDeleted > 0 ? DeleteResult.Deleted : DeleteResult.NotFound;
    }

    /// <summary>
    /// 在指定使用者的平台下新增帳戶：平台存在（且屬於該使用者）才寫入，否則回傳 <c>null</c>。
    /// 未指定階段／狀態時帶入預設值（Evaluation／Active），與資料庫欄位預設一致。
    /// </summary>
    public async Task<AccountDto?> CreateAccountAsync(long userId, CreateAccountInfo info, CancellationToken cancellationToken = default)
    {
        var exists = await _repository.PlatformExistsAsync(info.PlatformId, userId, cancellationToken);
        if (exists is false)
        {
            return null;
        }

        var account = new AccountDataModel
        {
            UserId = userId,
            Id = NewId("a"),
            PlatformId = info.PlatformId,
            Name = info.Name.Trim(),
            PlanSize = info.PlanSize,
            Stage = string.IsNullOrWhiteSpace(info.Stage) ? AccountStages.Evaluation : info.Stage.Trim(),
            Status = string.IsNullOrWhiteSpace(info.Status) ? AccountStatuses.Active : info.Status.Trim(),
            OpenedOn = info.OpenedOn,
        };
        await _repository.InsertAccountAsync(account, cancellationToken);
        return ToAccountDto(account);
    }

    /// <summary>
    /// 更新指定使用者的平台名稱；成功回傳 <c>true</c>。
    /// </summary>
    public async Task<bool> RenamePlatformAsync(long userId, string id, string name, CancellationToken cancellationToken = default)
    {
        var affected = await _repository.UpdatePlatformNameAsync(id, userId, name.Trim(), cancellationToken);
        return affected > 0;
    }

    /// <summary>
    /// 更新指定使用者的帳戶（名稱與 prop firm 生命週期欄位）。
    /// 採部分更新語意：<see cref="UpdateAccountInfo"/> 中為 <c>null</c> 的欄位沿用資料庫既有值，
    /// 讓只送名稱的既有改名請求不會把 stage／status 洗成預設值。找不到帳戶時回傳 <c>null</c>。
    /// </summary>
    public async Task<AccountDto?> UpdateAccountAsync(long userId, string id, UpdateAccountInfo info, CancellationToken cancellationToken = default)
    {
        var existing = await _repository.GetAccountAsync(id, userId, cancellationToken);
        if (existing is null)
        {
            return null;
        }

        existing.Name = info.Name.Trim();
        existing.PlanSize = info.ClearPlanSize ? null : info.PlanSize ?? existing.PlanSize;
        existing.Stage = string.IsNullOrWhiteSpace(info.Stage) ? existing.Stage : info.Stage.Trim();
        existing.Status = string.IsNullOrWhiteSpace(info.Status) ? existing.Status : info.Status.Trim();
        existing.OpenedOn = info.ClearOpenedOn ? null : info.OpenedOn ?? existing.OpenedOn;

        // 封存是顯示層收納：只有明確送 true／false 才動；已封存者重複封存保留原封存時間。
        existing.ArchivedAt = info.Archived switch
        {
            true => existing.ArchivedAt ?? DateTimeOffset.UtcNow,
            false => null,
            null => existing.ArchivedAt,
        };

        await _repository.UpdateAccountAsync(existing, cancellationToken);
        return ToAccountDto(existing);
    }

    /// <summary>
    /// 刪除指定使用者的帳戶。
    /// <para>
    /// 刪除保護（兩道，順序：金流 → 交易）：帳戶底下若還有資金帳本流水，回
    /// <see cref="DeleteResult.HasTransactions"/>；若還有交易紀錄，回
    /// <see cref="DeleteResult.HasTrades"/>。兩者皆由 Controller 轉 409，
    /// 要求使用者先處理該筆資料，不靜默刪除財務資料。
    /// </para>
    /// <para>
    /// <b>為什麼交易那道非擋不可</b>：交易與日記的所有查詢都以帳戶為範圍，帳戶一旦消失，
    /// 底下的列就變成 UI 永遠查不到、也刪不掉的懸掛資料，卻仍會混進以 user_id 為界的統計。
    /// 服務層先檢查資料關聯，Migration 0027 的複合外鍵
    /// <c>fk_trades_account</c> 只是資料庫層兜底。
    /// </para>
    /// <para>
    /// <b>日記的處置與交易刻意不同：連帶刪除，不擋下。</b>
    /// 舊日記端點（<c>PUT /api/journal</c>，已於 S3 移除）允許對**沒有交易的帳戶**寫日記（只驗
    /// 帳戶歸屬，不要求該鍵有交易），凍結表裡因此可能有這種歷史列，所以「兩道閘門都放行」不等於「底下沒有日記」。
    /// 通過交易檢查後仍存在的日記必然是無交易鍵，帳戶一消失就 UI 不可達；
    /// 刪帳戶是使用者明確的破壞性操作，一併收走是一致的語意，也避免再長出一批懸掛資料。
    /// 刪除在 Repository 的同一個 transaction 內完成，連帶則數會寫進 log。
    /// </para>
    /// </summary>
    public async Task<DeleteResult> DeleteAccountAsync(long userId, string id, CancellationToken cancellationToken = default)
    {
        var hasTransactions = await _transactionRepository.ExistsForAccountAsync(userId, id, cancellationToken);
        if (hasTransactions)
        {
            return DeleteResult.HasTransactions;
        }

        var hasTrades = await _tradeRepository.ExistsForAccountAsync(userId, id, cancellationToken);
        if (hasTrades)
        {
            return DeleteResult.HasTrades;
        }

        var (accountsDeleted, journalsDeleted) =
            await _repository.DeleteAccountWithJournalsAsync(id, userId, cancellationToken);

        if (journalsDeleted > 0)
        {
            // 204 沒有 body 可以帶這個數字，所以留在 log（見 DeletePlatformAsync 的同款說明）。
            _logger.LogInformation(
                "刪除帳戶 {AccountId}（使用者 {UserId}）連帶刪除了 {JournalCount} 則無交易鍵的日記。",
                id, userId, journalsDeleted);
        }

        return accountsDeleted > 0 ? DeleteResult.Deleted : DeleteResult.NotFound;
    }

    /// <summary>
    /// 為指定使用者新增標籤（去空白）；成功回傳 <c>true</c>。
    /// </summary>
    public async Task<bool> AddTagAsync(long userId, string tag, CancellationToken cancellationToken = default)
    {
        var normalized = tag.Trim();
        if (normalized.Length == 0)
        {
            return false;
        }
        return await _repository.InsertTagAsync(userId, normalized, cancellationToken);
    }

    /// <summary>
    /// 刪除指定使用者的標籤；成功回傳 <c>true</c>。
    /// </summary>
    public async Task<bool> RemoveTagAsync(long userId, string tag, CancellationToken cancellationToken = default)
    {
        var affected = await _repository.DeleteTagAsync(userId, tag.Trim(), cancellationToken);
        return affected > 0;
    }

    /// <summary>
    /// 由 DataModel 轉為帳戶 Dto。
    /// </summary>
    private static AccountDto ToAccountDto(AccountDataModel account) => new()
    {
        Id = account.Id,
        Name = account.Name,
        PlanSize = account.PlanSize,
        Stage = account.Stage,
        Status = account.Status,
        OpenedOn = account.OpenedOn,
        ArchivedAt = account.ArchivedAt,
    };

    /// <summary>
    /// 產生帶前綴的新 id（例如 <c>p3f9a1b2c</c>）。
    /// </summary>
    private static string NewId(string prefix) =>
        prefix + Guid.NewGuid().ToString("N")[..8];
}
