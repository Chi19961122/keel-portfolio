using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Repositories.PasswordReset;
using Chi.TradeLog.Repositories.Users;

namespace Chi.TradeLog.Services.Auth;

/// <summary>
/// 密碼重設 Service 實作（忘記密碼，無寄信版）。
/// token 明文只在 admin 產生連結當下回傳一次，DB 僅存 SHA-256；有效 24 小時、一次性。
/// 重設一律以 token 對應的 <c>user_id</c> 為準，不接受 client 指定使用者（多租戶鐵律）。
/// </summary>
public class PasswordResetService : IPasswordResetService
{
    /// <summary>
    /// 重設連結有效時數（24 小時）。
    /// </summary>
    private const int TokenLifetimeHours = 24;

    private readonly IUserRepository _userRepository;
    private readonly IPasswordResetRepository _resetRepository;
    private readonly TimeProvider _timeProvider;

    /// <summary>
    /// 建立密碼重設 Service。
    /// </summary>
    public PasswordResetService(
        IUserRepository userRepository,
        IPasswordResetRepository resetRepository,
        TimeProvider timeProvider)
    {
        _userRepository = userRepository;
        _resetRepository = resetRepository;
        _timeProvider = timeProvider;
    }

    /// <summary>
    /// 處理使用者的忘記密碼申請。
    /// email 存在且該使用者無待處理申請時才新增一筆申請；不存在則不做任何事。
    /// 無論 email 是否存在，行為一致（防帳號列舉）。
    /// </summary>
    public async Task RequestResetAsync(string email, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByEmailAsync(email.Trim().ToLowerInvariant(), cancellationToken);
        if (user is null)
        {
            // 帳號不存在也不透露：直接結束，回應與存在時一致（呼叫端一律 202）。
            return;
        }

        // 已有待處理申請則不重複 insert（避免同一使用者累積多筆未處理申請）。
        var pending = await _resetRepository.GetPendingByUserAsync(user.Id, cancellationToken);
        if (pending is not null)
        {
            return;
        }

        await _resetRepository.InsertRequestAsync(user.Id, _timeProvider.GetUtcNow(), cancellationToken);
    }

    /// <summary>
    /// 列出所有待處理的重設申請（供 admin 管理介面）。
    /// </summary>
    public async Task<IReadOnlyList<ResetRequestDto>> ListPendingRequestsAsync(CancellationToken cancellationToken = default)
    {
        var rows = await _resetRepository.ListPendingAsync(cancellationToken);
        return rows.Select(row => new ResetRequestDto
        {
            UserId = row.UserId,
            Email = row.Email,
            DisplayName = row.DisplayName,
            RequestedAt = row.RequestedAt,
        }).ToList();
    }

    /// <summary>
    /// 由 admin 為指定使用者產生重設連結：有待處理申請則補發，無則新建一筆已發放。
    /// 回傳明文 token（僅此一次）與到期時間；使用者不存在時回傳 <c>null</c>。
    /// </summary>
    public async Task<ResetLinkDto?> GenerateResetLinkAsync(long userId, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(userId, cancellationToken);
        if (user is null)
        {
            return null;
        }

        // 明文 token 僅在此回傳一次；DB 只存其 SHA-256 雜湊。
        var token = PasswordResetTokenHelper.GenerateToken();
        var tokenHash = PasswordResetTokenHelper.Hash(token);
        var issuedAt = _timeProvider.GetUtcNow();
        var expiresAt = issuedAt.AddHours(TokenLifetimeHours);

        var pending = await _resetRepository.GetPendingByUserAsync(userId, cancellationToken);
        if (pending is not null)
        {
            await _resetRepository.IssueAsync(pending.Id, tokenHash, issuedAt, expiresAt, cancellationToken);
        }
        else
        {
            await _resetRepository.InsertIssuedAsync(userId, issuedAt, tokenHash, issuedAt, expiresAt, cancellationToken);
        }

        return new ResetLinkDto { Token = token, ExpiresAt = expiresAt };
    }

    /// <summary>
    /// 以明文 token 重設密碼：驗證雜湊命中、未過期、未使用後，更新密碼、標記已使用並 bump 權杖版本號。
    /// 任何失敗（查無／過期／已用）一律回 <c>false</c>（不區分原因）。
    /// </summary>
    public async Task<bool> ResetPasswordAsync(string token, string newPassword, CancellationToken cancellationToken = default)
    {
        var tokenHash = PasswordResetTokenHelper.Hash(token);
        var row = await _resetRepository.GetByTokenHashAsync(tokenHash, cancellationToken);

        // 查無、已使用、無到期時間、或已過期 → 一律視為失敗（呼叫端回同一則泛化錯誤）。
        // 到期界線：now >= expires_at 即拒絕（剛好到期也拒絕）。
        var now = _timeProvider.GetUtcNow();
        if (row is null
            || row.UsedAt is not null
            || row.ExpiresAt is null
            || now >= row.ExpiresAt.Value)
        {
            return false;
        }

        // 重設一律以 token 對應的 user_id 為準（不接受 client 指定使用者）。
        await _userRepository.UpdatePasswordAsync(
            row.UserId, BCrypt.Net.BCrypt.HashPassword(newPassword), cancellationToken);
        // 一次性：標記已使用，避免同一連結重複重設。
        await _resetRepository.MarkUsedAsync(row.Id, now, cancellationToken);
        // bump 權杖版本號：重設成功後既有 JWT 立即失效，強制以新密碼重新登入。
        await _userRepository.BumpTokenVersionAsync(row.UserId, cancellationToken);
        return true;
    }
}
