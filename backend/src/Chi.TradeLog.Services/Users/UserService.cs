using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Repositories.Settings;
using Chi.TradeLog.Repositories.Users;

namespace Chi.TradeLog.Services.Users;

/// <summary>
/// 使用者管理 Service 實作。密碼一律以 BCrypt 雜湊儲存；
/// 建立使用者時一併植入預設標籤，讓新使用者的下拉選單不為空。
/// </summary>
public class UserService : IUserService
{
    /// <summary>
    /// 系統預設密碼（管理員建立帳號或重設密碼時使用；使用者可自行變更）。
    /// </summary>
    public const string DefaultPassword = "changeme123";

    // 新使用者的預設標籤（與 migration 0004 的種子一致）。
    private static readonly string[] DefaultTags =
        ["breakout", "retest", "trend", "reversal", "range", "false-breakout"];

    private readonly IUserRepository _userRepository;
    private readonly ISettingsRepository _settingsRepository;

    /// <summary>
    /// 建立使用者管理 Service。
    /// </summary>
    public UserService(IUserRepository userRepository, ISettingsRepository settingsRepository)
    {
        _userRepository = userRepository;
        _settingsRepository = settingsRepository;
    }

    /// <summary>
    /// 取得所有使用者摘要。
    /// </summary>
    public async Task<IReadOnlyList<UserSummaryDto>> ListAsync(CancellationToken cancellationToken = default)
    {
        var users = await _userRepository.GetAllAsync(cancellationToken);
        return users.Select(ToSummary).ToList();
    }

    /// <summary>
    /// 建立使用者（未指定密碼時使用預設）；電子郵件已存在時回傳 <c>null</c>。
    /// 走共用建立路徑 <see cref="CreateUserWithDefaultsAsync"/>（BCrypt 雜湊＋植入預設標籤）。
    /// </summary>
    public async Task<CreateUserResultDto?> CreateAsync(CreateUserInfo info, CancellationToken cancellationToken = default)
    {
        var password = string.IsNullOrWhiteSpace(info.Password) ? DefaultPassword : info.Password;
        var user = await CreateUserWithDefaultsAsync(info.Email, info.Name, password, cancellationToken);
        return user is null
            ? null
            : new CreateUserResultDto { User = ToSummary(user), TemporaryPassword = password };
    }

    /// <summary>
    /// 自助註冊：以使用者提供的密碼建立一般（非管理員）帳號，並植入預設標籤；
    /// 回傳建立的使用者摘要（供呼叫端簽發權杖），電子郵件已存在時回傳 <c>null</c>。
    /// 與管理員建立走同一條共用路徑 <see cref="CreateUserWithDefaultsAsync"/>，seed 完全一致。
    /// </summary>
    public async Task<UserSummaryDto?> RegisterAsync(RegisterUserInfo info, CancellationToken cancellationToken = default)
    {
        var user = await CreateUserWithDefaultsAsync(info.Email, info.DisplayName, info.Password, cancellationToken);
        return user is null ? null : ToSummary(user);
    }

    /// <summary>
    /// 建立使用者的共用內部路徑：正規化 email、去重檢查、以 BCrypt 雜湊指定密碼建立帳號，
    /// 並植入與 migration 0004 一致的預設標籤（掛在新使用者自己的 <c>user_id</c> 下，符合多租戶隔離）。
    /// 電子郵件已存在時回傳 <c>null</c>。
    /// <para>
    /// <b>安全不變量</b>：<c>is_admin</c> 於此寫死為 <c>false</c>——管理員建立與自助註冊皆走此路徑，
    /// 兩者一律建立非管理員帳號，<b>不接受任何來自呼叫端的管理員旗標</b>（避免經參數提權）。
    /// 提升為管理員只能透過既有的使用者管理更新路徑（需管理員授權）。
    /// </para>
    /// </summary>
    private async Task<UserDataModel?> CreateUserWithDefaultsAsync(
        string email, string displayName, string password, CancellationToken cancellationToken)
    {
        var normalizedEmail = email.Trim().ToLowerInvariant();
        if (await _userRepository.ExistsByEmailAsync(normalizedEmail, cancellationToken))
        {
            return null;
        }

        var user = new UserDataModel
        {
            Email = normalizedEmail,
            DisplayName = displayName.Trim(),
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(password),
            IsAdmin = false,
        };
        user.Id = await _userRepository.InsertAsync(user, cancellationToken);

        // 植入預設標籤，讓新使用者的新增交易下拉選單有內容可選。
        foreach (var tag in DefaultTags)
        {
            await _settingsRepository.InsertTagAsync(user.Id, tag, cancellationToken);
        }

        return user;
    }

    /// <summary>
    /// 將指定使用者密碼重設為預設，回傳該預設密碼；找不到時回傳 <c>null</c>。
    /// </summary>
    public async Task<string?> ResetPasswordAsync(long id, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(id, cancellationToken);
        if (user is null)
        {
            return null;
        }

        await _userRepository.UpdatePasswordAsync(id, BCrypt.Net.BCrypt.HashPassword(DefaultPassword), cancellationToken);
        // bump 權杖版本號：admin 重設密碼後，該使用者既有 JWT 立即失效（強制重新登入）。
        await _userRepository.BumpTokenVersionAsync(id, cancellationToken);
        return DefaultPassword;
    }

    /// <summary>
    /// 由本人變更密碼：驗證目前密碼後更新。
    /// <para>
    /// <b>示範帳號防劫持</b>：<c>is_demo</c> 帳號的密碼是公開的，任何人都能登入；
    /// 若允許改密碼，第一個登入的人就能把它改掉、讓其他人再也進不去這個展示帳號。
    /// 故一律拒絕（<see cref="UserMutationResult.DemoAccountBlocked"/>），且**不執行任何寫入**。
    /// </para>
    /// </summary>
    public async Task<UserMutationResult> ChangePasswordAsync(
        ChangePasswordInfo info, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByEmailAsync(info.Email.Trim().ToLowerInvariant(), cancellationToken);
        if (user is null || BCrypt.Net.BCrypt.Verify(info.CurrentPassword, user.PasswordHash) is false)
        {
            // 不區分「帳號不存在」與「密碼錯誤」，避免回應成為帳號存在與否的判別依據。
            return UserMutationResult.InvalidCurrentPassword;
        }

        // 密碼正確才判斷 demo：先驗密碼再擋，才不會讓「回應差異」洩漏某帳號是不是示範帳號。
        if (user.IsDemo)
        {
            return UserMutationResult.DemoAccountBlocked;
        }

        await _userRepository.UpdatePasswordAsync(user.Id, BCrypt.Net.BCrypt.HashPassword(info.NewPassword), cancellationToken);
        // bump 權杖版本號：本人改密碼後既有 JWT（含其他裝置）立即失效。
        // 呼叫端（AuthController）於此之後重新簽發權杖，新權杖將攜帶 bump 後的版本，目前裝置無感續用。
        await _userRepository.BumpTokenVersionAsync(user.Id, cancellationToken);
        return UserMutationResult.Ok;
    }

    /// <summary>
    /// 更新使用者基本資料（名稱／email／管理員旗標）。
    /// 電子郵件重複或會使系統失去最後一位管理員時拒絕。
    /// </summary>
    public async Task<UserMutationResult> UpdateAsync(long id, UpdateUserInfo info, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(id, cancellationToken);
        if (user is null)
        {
            return UserMutationResult.NotFound;
        }

        var email = info.Email.Trim().ToLowerInvariant();
        var emailChanged = email != user.Email;
        if (emailChanged && await _userRepository.ExistsByEmailAsync(email, cancellationToken))
        {
            return UserMutationResult.EmailConflict;
        }

        // 降權保護：不可讓系統失去最後一位管理員。
        if (user.IsAdmin && info.IsAdmin is false
            && await _userRepository.CountAdminsAsync(cancellationToken) <= 1)
        {
            return UserMutationResult.LastAdminBlocked;
        }

        await _userRepository.UpdateProfileAsync(id, email, info.Name.Trim(), info.IsAdmin, cancellationToken);
        // admin 改了 email 才 bump：email 是權杖身分鍵，改後強制對方乾淨登出（#6）。
        // 僅改名稱／管理員旗標不影響現有 session，不 bump。
        if (emailChanged)
        {
            await _userRepository.BumpTokenVersionAsync(id, cancellationToken);
        }
        return UserMutationResult.Ok;
    }

    /// <summary>
    /// 由本人更新自己的個人檔案（顯示名稱／電子郵件）。
    /// 管理員旗標沿用原值（本人不得自改權限）；電子郵件重複時拒絕。
    /// <para>
    /// <b>示範帳號防劫持</b>：<c>is_demo</c> 帳號不得由登入者變更——email 是登入帳號本身，
    /// 改掉等於把公開展示帳號整個換名劫走。連同顯示名稱一併拒絕：本方法是單一寫入路徑，
    /// 只擋 email 會讓「改名」變成繞過用的半開後門，且展示帳號的名稱本來就不該被隨機訪客改。
    /// </para>
    /// </summary>
    public async Task<UserMutationResult> UpdateOwnProfileAsync(
        string currentEmail, string name, string newEmail, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByEmailAsync(currentEmail.Trim().ToLowerInvariant(), cancellationToken);
        if (user is null)
        {
            return UserMutationResult.NotFound;
        }

        if (user.IsDemo)
        {
            return UserMutationResult.DemoAccountBlocked;
        }

        var email = newEmail.Trim().ToLowerInvariant();
        var emailChanged = email != user.Email;
        if (emailChanged && await _userRepository.ExistsByEmailAsync(email, cancellationToken))
        {
            return UserMutationResult.EmailConflict;
        }

        await _userRepository.UpdateProfileAsync(user.Id, email, name.Trim(), user.IsAdmin, cancellationToken);
        // 本人改自己 email 才 bump：舊裝置下線。呼叫端（AuthController）於此之後回發新權杖，
        // 新權杖攜帶 bump 後的版本與新 email，維持既有「改 email 回發新 token」不變量（bump 先於簽發）。
        if (emailChanged)
        {
            await _userRepository.BumpTokenVersionAsync(user.Id, cancellationToken);
        }
        return UserMutationResult.Ok;
    }

    /// <summary>
    /// 刪除使用者（其所有資料由外鍵串接刪除）；會使系統失去最後一位管理員時拒絕。
    /// </summary>
    public async Task<UserMutationResult> DeleteAsync(long id, CancellationToken cancellationToken = default)
    {
        var user = await _userRepository.GetByIdAsync(id, cancellationToken);
        if (user is null)
        {
            return UserMutationResult.NotFound;
        }

        if (user.IsAdmin && await _userRepository.CountAdminsAsync(cancellationToken) <= 1)
        {
            return UserMutationResult.LastAdminBlocked;
        }

        await _userRepository.DeleteAsync(id, cancellationToken);
        return UserMutationResult.Ok;
    }

    /// <summary>
    /// 由 DataModel 轉為摘要 Dto。
    /// </summary>
    private static UserSummaryDto ToSummary(UserDataModel user) => new()
    {
        Id = user.Id,
        Name = user.DisplayName,
        Email = user.Email,
        IsAdmin = user.IsAdmin,
    };
}
