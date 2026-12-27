using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Repositories.Settings;

namespace Chi.TradeLog.Tests.TestDoubles;

/// <summary>
/// 共用的 <see cref="ISettingsRepository"/> 測試替身：
/// 可設定帳戶／平台是否存在，並記錄植入的商品與標籤。
/// </summary>
public class StubSettingsRepository : ISettingsRepository
{
    /// <summary>
    /// AccountExistsAsync 的回傳值（預設 true）。
    /// </summary>
    public bool AccountExists { get; set; } = true;

    /// <summary>
    /// PlatformExistsAsync 的回傳值（預設 true）。
    /// </summary>
    public bool PlatformExists { get; set; } = true;

    /// <summary>
    /// GetAccountAsync 要回傳的帳戶（<c>null</c> 代表找不到）。
    /// </summary>
    public AccountDataModel? Account { get; set; } = new()
    {
        UserId = 1,
        Id = "a1",
        PlatformId = "p1",
        Name = "Main",
        Stage = "Evaluation",
        Status = "Active",
    };

    /// <summary>
    /// 最後一次寫入的帳戶（新增或更新），供測試檢查欄位。
    /// </summary>
    public AccountDataModel? SavedAccount { get; private set; }

    /// <summary>
    /// 曾植入的標籤（依呼叫順序）。
    /// </summary>
    public List<string> InsertedTags { get; } = [];

    /// <summary>
    /// 保留收到的原始標籤供刪除路由測試核對。
    /// </summary>
    public List<string> RemovedTags { get; } = [];

    /// <summary>
    /// 回傳空平台清單。
    /// </summary>
    public Task<IReadOnlyList<PlatformDataModel>> GetPlatformsAsync(long userId, CancellationToken cancellationToken = default)
        => Task.FromResult<IReadOnlyList<PlatformDataModel>>([]);

    /// <summary>
    /// 回傳空帳戶清單。
    /// </summary>
    public Task<IReadOnlyList<AccountDataModel>> GetAccountsAsync(long userId, CancellationToken cancellationToken = default)
        => Task.FromResult<IReadOnlyList<AccountDataModel>>([]);

    /// <summary>
    /// 回傳 <see cref="Account"/>（模擬 SQL 的 user_id 過濾：使用者不符時回 <c>null</c>）。
    /// <para>
    /// 同時遵守 <see cref="AccountExists"/>：真實 Repository 的兩個方法查的是同一張表，
    /// 替身若讓「不存在」與「查得到」同時成立，會讓依賴其中一個方法的測試得到不可能的狀態。
    /// </para>
    /// </summary>
    public Task<AccountDataModel?> GetAccountAsync(string id, long userId, CancellationToken cancellationToken = default)
        => Task.FromResult(AccountExists && Account is not null && Account.UserId == userId ? Account : null);

    /// <summary>
    /// 回傳空標籤清單。
    /// </summary>
    public Task<IReadOnlyList<string>> GetTagsAsync(long userId, CancellationToken cancellationToken = default)
        => Task.FromResult<IReadOnlyList<string>>([]);

    /// <summary>
    /// 儲存的紀律規則 JSON（測試可讀寫）。
    /// </summary>
    public string? DisciplineRules { get; set; }

    /// <summary>
    /// 回傳 <see cref="DisciplineRules"/>。
    /// </summary>
    public Task<string?> GetDisciplineRulesAsync(long userId, CancellationToken cancellationToken = default)
        => Task.FromResult(DisciplineRules);

    /// <summary>
    /// 寫入 <see cref="DisciplineRules"/>。
    /// </summary>
    public Task<int> UpdateDisciplineRulesAsync(long userId, string rulesJson, CancellationToken cancellationToken = default)
    {
        DisciplineRules = rulesJson;
        return Task.FromResult(1);
    }

    /// <summary>
    /// 依 <see cref="PlatformExists"/> 回傳。
    /// </summary>
    public Task<bool> PlatformExistsAsync(string id, long userId, CancellationToken cancellationToken = default)
        => Task.FromResult(PlatformExists);

    /// <summary>
    /// 依 <see cref="AccountExists"/> 回傳。
    /// </summary>
    public Task<bool> AccountExistsAsync(string id, long userId, CancellationToken cancellationToken = default)
        => Task.FromResult(AccountExists);

    /// <summary>
    /// 不做事。
    /// </summary>
    public Task InsertPlatformAsync(PlatformDataModel platform, CancellationToken cancellationToken = default)
        => Task.CompletedTask;

    /// <summary>
    /// 連帶刪除的日記則數（測試可設定；預設 0）。
    /// </summary>
    public int JournalsDeletedOnDelete { get; set; }

    /// <summary>
    /// 視為成功刪除，並回報 <see cref="JournalsDeletedOnDelete"/> 則連帶刪除的日記。
    /// </summary>
    public Task<(int PlatformsDeleted, int JournalsDeleted)> DeletePlatformWithJournalsAsync(
        string id, long userId, CancellationToken cancellationToken = default)
        => Task.FromResult((1, JournalsDeletedOnDelete));

    /// <summary>
    /// 視為成功改名。
    /// </summary>
    public Task<int> UpdatePlatformNameAsync(string id, long userId, string name, CancellationToken cancellationToken = default)
        => Task.FromResult(1);

    /// <summary>
    /// 記錄更新的帳戶並視為成功。
    /// </summary>
    public Task<int> UpdateAccountAsync(AccountDataModel account, CancellationToken cancellationToken = default)
    {
        SavedAccount = account;
        return Task.FromResult(1);
    }

    /// <summary>
    /// 記錄植入的帳戶。
    /// </summary>
    public Task InsertAccountAsync(AccountDataModel account, CancellationToken cancellationToken = default)
    {
        SavedAccount = account;
        return Task.CompletedTask;
    }

    /// <summary>
    /// 視為成功刪除，並回報 <see cref="JournalsDeletedOnDelete"/> 則連帶刪除的日記。
    /// </summary>
    public Task<(int AccountsDeleted, int JournalsDeleted)> DeleteAccountWithJournalsAsync(
        string id, long userId, CancellationToken cancellationToken = default)
        => Task.FromResult((1, JournalsDeletedOnDelete));

    /// <summary>
    /// 記錄植入的標籤。
    /// </summary>
    public Task<bool> InsertTagAsync(long userId, string name, CancellationToken cancellationToken = default)
    {
        InsertedTags.Add(name);
        return Task.FromResult(true);
    }

    /// <summary>
    /// 視為成功刪除。
    /// </summary>
    public Task<int> DeleteTagAsync(long userId, string name, CancellationToken cancellationToken = default)
    {
        RemovedTags.Add(name);
        return Task.FromResult(1);
    }
}
