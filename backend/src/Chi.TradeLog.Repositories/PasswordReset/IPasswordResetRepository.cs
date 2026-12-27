using Chi.TradeLog.Common.Models.DataModels;

namespace Chi.TradeLog.Repositories.PasswordReset;

/// <summary>
/// 密碼重設 token 資料存取層（Repository）。
/// </summary>
public interface IPasswordResetRepository
{
    /// <summary>
    /// 取得指定使用者尚待處理的申請（<c>token_hash IS NULL</c> 且 <c>used_at IS NULL</c>）；無則回傳 <c>null</c>。
    /// </summary>
    Task<PasswordResetTokenDataModel?> GetPendingByUserAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 新增一筆待處理申請（token_hash 為 NULL）。
    /// </summary>
    Task InsertRequestAsync(long userId, DateTimeOffset requestedAt, CancellationToken cancellationToken = default);

    /// <summary>
    /// 列出所有待處理申請（join users 取 email／顯示名稱），依申請時間排序。
    /// </summary>
    Task<IReadOnlyList<PasswordResetRequestDataModel>> ListPendingAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// 將既有的待處理申請補上 token（發放）：填入雜湊／發放時間／到期時間。
    /// </summary>
    Task IssueAsync(
        long id, string tokenHash, DateTimeOffset issuedAt, DateTimeOffset expiresAt,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 直接新增一筆已發放的申請（使用者無待處理申請時使用）。
    /// </summary>
    Task InsertIssuedAsync(
        long userId, DateTimeOffset requestedAt, string tokenHash, DateTimeOffset issuedAt, DateTimeOffset expiresAt,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// 依 token 雜湊取得申請（供重設密碼比對）；找不到時回傳 <c>null</c>。
    /// </summary>
    Task<PasswordResetTokenDataModel?> GetByTokenHashAsync(string tokenHash, CancellationToken cancellationToken = default);

    /// <summary>
    /// 標記指定申請為已使用（填入 used_at）。
    /// </summary>
    Task MarkUsedAsync(long id, DateTimeOffset usedAt, CancellationToken cancellationToken = default);
}
