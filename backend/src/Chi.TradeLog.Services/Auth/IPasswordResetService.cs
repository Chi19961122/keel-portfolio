using Chi.TradeLog.Common.Models.Dtos;

namespace Chi.TradeLog.Services.Auth;

/// <summary>
/// 密碼重設（忘記密碼，無寄信版）業務邏輯層（Service）。
/// </summary>
public interface IPasswordResetService
{
    /// <summary>
    /// 處理使用者的忘記密碼申請。
    /// email 存在且該使用者無待處理申請時才新增一筆申請；不存在則不做任何事。
    /// <b>無論 email 是否存在，回傳行為一致（防帳號列舉）</b>——呼叫端一律回 202。
    /// </summary>
    Task RequestResetAsync(string email, CancellationToken cancellationToken = default);

    /// <summary>
    /// 列出所有待處理的重設申請（供 admin 管理介面）。
    /// </summary>
    Task<IReadOnlyList<ResetRequestDto>> ListPendingRequestsAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// 由 admin 為指定使用者產生重設連結：有待處理申請則補發，無則新建一筆已發放。
    /// 回傳明文 token（僅此一次）與到期時間；使用者不存在時回傳 <c>null</c>。
    /// </summary>
    Task<ResetLinkDto?> GenerateResetLinkAsync(long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// 以明文 token 重設密碼：驗證雜湊命中、未過期、未使用後，更新密碼、標記已使用並 bump 權杖版本號。
    /// <b>任何失敗（查無／過期／已用）一律回 <c>false</c></b>（呼叫端回同一則泛化 400，不區分原因）。
    /// </summary>
    Task<bool> ResetPasswordAsync(string token, string newPassword, CancellationToken cancellationToken = default);
}
