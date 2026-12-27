using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;

namespace Chi.TradeLog.Services.Settings;

/// <summary>
/// 設定業務邏輯層（Service）。所有操作皆以使用者為範圍（多租戶隔離）。
/// </summary>
public interface ISettingsService
{
    /// <summary>
    /// 取得指定使用者的彙總設定（平台/帳戶、標籤）。
    /// </summary>
    Task<SettingsDto> GetSettingsAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 取得指定使用者的紀律規則 JSON；未設定時回傳 <c>null</c>。
    /// </summary>
    Task<string?> GetDisciplineRulesAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 儲存指定使用者的紀律規則 JSON。
    /// </summary>
    Task SaveDisciplineRulesAsync(long userId, string rulesJson, CancellationToken cancellationToken = default);

    /// <summary>
    /// 為指定使用者新增平台，回傳建立後的平台（含空帳戶清單）。
    /// </summary>
    Task<PlatformDto> CreatePlatformAsync(long userId, CreatePlatformInfo info, CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除指定使用者的平台；底下帳戶仍有資金帳本流水時回
    /// <see cref="DeleteResult.HasTransactions"/>（不靜默刪金流），
    /// 仍有交易時回 <see cref="DeleteResult.HasTrades"/>（不留下 UI 查不到的懸掛交易）。
    /// 通過檢查後，底下帳戶的日記（必為無交易鍵）會被連帶刪除。
    /// </summary>
    Task<DeleteResult> DeletePlatformAsync(long userId, string id, CancellationToken cancellationToken = default);

    /// <summary>
    /// 在指定使用者的平台下新增帳戶；平台不存在時回傳 <c>null</c>。
    /// </summary>
    Task<AccountDto?> CreateAccountAsync(long userId, CreateAccountInfo info, CancellationToken cancellationToken = default);

    /// <summary>
    /// 更新指定使用者的平台名稱；成功回傳 <c>true</c>。
    /// </summary>
    Task<bool> RenamePlatformAsync(long userId, string id, string name, CancellationToken cancellationToken = default);

    /// <summary>
    /// 更新指定使用者的帳戶（名稱與 prop firm 生命週期欄位；null 欄位沿用既有值）；
    /// 找不到帳戶時回傳 <c>null</c>。
    /// </summary>
    Task<AccountDto?> UpdateAccountAsync(long userId, string id, UpdateAccountInfo info, CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除指定使用者的帳戶；底下仍有資金帳本流水時回
    /// <see cref="DeleteResult.HasTransactions"/>（不靜默刪金流），
    /// 仍有交易時回 <see cref="DeleteResult.HasTrades"/>（不留下 UI 查不到的懸掛交易）。
    /// 通過檢查後，該帳戶的日記（必為無交易鍵）會被連帶刪除。
    /// </summary>
    Task<DeleteResult> DeleteAccountAsync(long userId, string id, CancellationToken cancellationToken = default);

    /// <summary>
    /// 為指定使用者新增標籤；成功回傳 <c>true</c>。
    /// </summary>
    Task<bool> AddTagAsync(long userId, string tag, CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除指定使用者的標籤；成功回傳 <c>true</c>。
    /// </summary>
    Task<bool> RemoveTagAsync(long userId, string tag, CancellationToken cancellationToken = default);
}
