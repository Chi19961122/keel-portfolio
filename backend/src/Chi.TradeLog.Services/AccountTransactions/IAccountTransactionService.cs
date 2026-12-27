using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;

namespace Chi.TradeLog.Services.AccountTransactions;

/// <summary>
/// 資金帳本流水業務邏輯層（Service）。所有操作皆以使用者為範圍（多租戶隔離）。
/// </summary>
public interface IAccountTransactionService
{
    /// <summary>
    /// 依查詢資訊取得流水（以使用者為範圍；未指定帳戶時回傳全部）。
    /// </summary>
    Task<IReadOnlyList<AccountTransactionDto>> GetTransactionsAsync(
        AccountTransactionQueryInfo info,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 取得指定流水；找不到或不屬於該使用者時回傳 <c>null</c>。
    /// </summary>
    Task<AccountTransactionDto?> GetTransactionAsync(long id, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 新增一筆流水：先驗帳戶歸屬，並依類型決定入庫金額的正負號；
    /// 帳戶不存在或不屬於該使用者時回傳 <c>null</c>。
    /// </summary>
    Task<(AccountTransactionMutationResult Outcome, AccountTransactionDto? Transaction)> CreateTransactionAsync(
        SaveAccountTransactionInfo info,
        CancellationToken cancellationToken = default,
        Guid? requestId = null);

    /// <summary>
    /// 更新指定流水（帳戶不因編輯而改變）；找不到或不屬於該使用者時回傳 <c>null</c>。
    /// </summary>
    Task<(AccountTransactionMutationResult Outcome, AccountTransactionDto? Transaction)> UpdateTransactionAsync(
        long id,
        SaveAccountTransactionInfo info,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 刪除指定使用者的指定流水；有刪到列時回傳 <c>true</c>。
    /// </summary>
    Task<bool> DeleteTransactionAsync(long id, long userId, CancellationToken cancellationToken = default);
}
