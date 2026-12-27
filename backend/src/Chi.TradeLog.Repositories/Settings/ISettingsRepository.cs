using Chi.TradeLog.Common.Models.DataModels;

namespace Chi.TradeLog.Repositories.Settings;

/// <summary>
/// 設定資料存取層（Repository）。所有操作皆以使用者為範圍（多租戶隔離）。
/// </summary>
public interface ISettingsRepository
{
    /// <summary>
    /// 取得指定使用者的所有平台。
    /// </summary>
    Task<IReadOnlyList<PlatformDataModel>> GetPlatformsAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 取得指定使用者的所有帳戶。
    /// </summary>
    Task<IReadOnlyList<AccountDataModel>> GetAccountsAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 依 id 取得指定使用者的單一帳戶；找不到（或不屬於該使用者）時回傳 <c>null</c>。
    /// </summary>
    Task<AccountDataModel?> GetAccountAsync(string id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 取得指定使用者的所有標籤。
    /// </summary>
    Task<IReadOnlyList<string>> GetTagsAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 取得指定使用者的紀律規則 JSON；未設定時回傳 <c>null</c>。
    /// </summary>
    Task<string?> GetDisciplineRulesAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 更新指定使用者的紀律規則 JSON（該列不存在時建立），回傳受影響列數。
    /// </summary>
    Task<int> UpdateDisciplineRulesAsync(long userId, string rulesJson, CancellationToken cancellationToken = default);

    /// <summary>
    /// 判斷指定使用者是否擁有該平台。
    /// </summary>
    Task<bool> PlatformExistsAsync(string id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 判斷指定使用者是否擁有該帳戶。
    /// </summary>
    Task<bool> AccountExistsAsync(string id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 新增平台（含 user_id）。
    /// </summary>
    Task InsertPlatformAsync(PlatformDataModel platform, CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除指定使用者的平台（帳戶由外鍵串接刪除），並在**同一 transaction** 內
    /// 一併刪除其底下所有帳戶的日記；找不到平台時一列都不動。
    /// </summary>
    /// <returns>受影響的平台列數，以及被連帶刪除的日記列數。</returns>
    Task<(int PlatformsDeleted, int JournalsDeleted)> DeletePlatformWithJournalsAsync(
        string id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 更新指定使用者的平台名稱，回傳受影響列數。
    /// </summary>
    Task<int> UpdatePlatformNameAsync(string id, long userId, string name, CancellationToken cancellationToken = default);

    /// <summary>
    /// 更新指定使用者的帳戶（名稱與 prop firm 生命週期欄位），回傳受影響列數。
    /// </summary>
    Task<int> UpdateAccountAsync(AccountDataModel account, CancellationToken cancellationToken = default);

    /// <summary>
    /// 新增帳戶（含 user_id 與 prop firm 生命週期欄位）。
    /// </summary>
    Task InsertAccountAsync(AccountDataModel account, CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除指定使用者的帳戶，並在**同一 transaction** 內一併刪除該帳戶的日記；
    /// 找不到帳戶（或不屬於該使用者）時一列都不動。
    /// </summary>
    /// <returns>受影響的帳戶列數，以及被連帶刪除的日記列數。</returns>
    Task<(int AccountsDeleted, int JournalsDeleted)> DeleteAccountWithJournalsAsync(
        string id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 為指定使用者新增標籤（已存在則不重複），回傳是否新增。
    /// </summary>
    Task<bool> InsertTagAsync(long userId, string name, CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除指定使用者的標籤，回傳受影響列數。
    /// </summary>
    Task<int> DeleteTagAsync(long userId, string name, CancellationToken cancellationToken = default);
}
