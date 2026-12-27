using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using Chi.TradeLog.Api.Mapping;
using Chi.TradeLog.Api.Filters;
using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Enums;
using Chi.TradeLog.Common.Models.InfoModels;
using Chi.TradeLog.Common.Options;
using Chi.TradeLog.Services.Auth;
using Chi.TradeLog.Services.Users;
using FluentValidation;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace Chi.TradeLog.Api.Controllers;

/// <summary>
/// 認證 API（登入、換發權杖、變更密碼、忘記密碼）。
/// </summary>
[Route("api/[controller]")]
public class AuthController : ApiControllerBase
{
    private readonly IAuthService _authService;
    private readonly IUserService _userService;
    private readonly IPasswordResetService _passwordResetService;
    private readonly IValidator<LoginParameter> _loginValidator;
    private readonly IValidator<RegisterParameter> _registerValidator;
    private readonly IValidator<ChangePasswordParameter> _changePasswordValidator;
    private readonly IValidator<UpdateProfileParameter> _updateProfileValidator;
    private readonly IValidator<ForgotPasswordParameter> _forgotPasswordValidator;
    private readonly IValidator<ResetPasswordParameter> _resetPasswordValidator;
    private readonly AuthOptions _authOptions;

    /// <summary>
    /// 建立認證 Controller。
    /// </summary>
    public AuthController(
        IAuthService authService,
        IUserService userService,
        IPasswordResetService passwordResetService,
        IValidator<LoginParameter> loginValidator,
        IValidator<RegisterParameter> registerValidator,
        IValidator<ChangePasswordParameter> changePasswordValidator,
        IValidator<UpdateProfileParameter> updateProfileValidator,
        IValidator<ForgotPasswordParameter> forgotPasswordValidator,
        IValidator<ResetPasswordParameter> resetPasswordValidator,
        IOptions<AuthOptions> authOptions)
    {
        _authService = authService;
        _userService = userService;
        _passwordResetService = passwordResetService;
        _loginValidator = loginValidator;
        _registerValidator = registerValidator;
        _changePasswordValidator = changePasswordValidator;
        _updateProfileValidator = updateProfileValidator;
        _forgotPasswordValidator = forgotPasswordValidator;
        _resetPasswordValidator = resetPasswordValidator;
        _authOptions = authOptions.Value;
    }

    /// <summary>
    /// 以電子郵件與密碼登入，成功回傳 JWT 與使用者資訊。
    /// </summary>
    /// <param name="parameter">登入參數。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>權杖與使用者。</returns>
    /// <response code="200">登入成功。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="401">帳號或密碼錯誤。</response>
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(AuthViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<AuthViewModel>> LoginAsync(
        [FromBody] LoginParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _loginValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var result = await _authService.LoginAsync(
            parameter.Email, parameter.Password, parameter.Remember, cancellationToken);
        if (result is null)
        {
            return Unauthorized();
        }

        return Ok(ApiMapper.ToViewModel(result));
    }

    /// <summary>
    /// 自助註冊：以電子郵件、密碼、顯示名稱建立一般（非管理員）帳號，成功後直接簽發 JWT（註冊即登入）。
    /// 帳號一律為非管理員（Service 層寫死 <c>is_admin=false</c>，不接受任何管理員旗標）；
    /// 電子郵件已被使用時回 409（此處註冊 UX 優先於防帳號列舉，計畫已裁定）。
    /// </summary>
    /// <param name="parameter">註冊參數（email／password／displayName）。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>權杖與使用者。</returns>
    /// <response code="200">註冊成功（含權杖，直接登入）。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="403">註冊功能未開放（Auth:RegistrationEnabled 為 false）。</response>
    /// <response code="409">電子郵件已被使用。</response>
    /// <response code="429">請求過於頻繁。</response>
    [HttpPost("register")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(typeof(AuthViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<AuthViewModel>> RegisterAsync(
        [FromBody] RegisterParameter parameter,
        CancellationToken cancellationToken)
    {
        // 公開部署可關閉自助註冊（環境變數 Auth__RegistrationEnabled=false）。
        if (_authOptions.RegistrationEnabled is false)
        {
            return StatusCode(
                StatusCodes.Status403Forbidden,
                new ProblemDetails { Title = "註冊功能目前未開放", Status = StatusCodes.Status403Forbidden });
        }

        var validation = await _registerValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var info = ApiMapper.ToInfo(parameter);
        var created = await _userService.RegisterAsync(info, cancellationToken);
        if (created is null)
        {
            return Conflict(new ProblemDetails { Title = "電子郵件已被使用", Status = StatusCodes.Status409Conflict });
        }

        // 註冊即登入：走既有 AuthService 簽發路徑（RefreshAsync），不另寫簽發。
        // 新帳號 token_version 為 0，簽出的權杖帶對應的 ver claim。以已正規化的 email 取回使用者。
        var auth = await _authService.RefreshAsync(created.Email, remember: true, cancellationToken);
        if (auth is null)
        {
            return Unauthorized();
        }

        return Ok(ApiMapper.ToViewModel(auth));
    }

    /// <summary>
    /// 以目前有效的權杖換發新的 JWT（延長工作階段，前端於到期前呼叫）。
    /// </summary>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>新的權杖與使用者。</returns>
    /// <response code="200">換發成功。</response>
    /// <response code="401">權杖無效或已過期。</response>
    [HttpPost("refresh")]
    [Authorize]
    // 唯讀展示模式的唯一豁免：本端點是 POST 但只換發權杖、不改任何業務資料。
    // 擋掉會讓示範工作階段在權杖到期後直接死掉（訪客看到無預警登出）。
    [AllowDemoAccount]
    [ProducesResponseType(typeof(AuthViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<AuthViewModel>> RefreshAsync(CancellationToken cancellationToken)
    {
        var email = User.FindFirstValue(JwtRegisteredClaimNames.Email);
        if (string.IsNullOrEmpty(email))
        {
            return Unauthorized();
        }

        var result = await _authService.RefreshAsync(email, IsRememberedSession(), cancellationToken);
        if (result is null)
        {
            return Unauthorized();
        }

        return Ok(ApiMapper.ToViewModel(result));
    }

    /// <summary>
    /// 由登入的使用者變更自己的密碼。
    /// 改密碼會 bump 權杖版本號使既有 JWT（含其他裝置）失效，因此成功後回發帶新版本的權杖，
    /// 目前裝置需以此新權杖取代舊權杖才不會於下一次請求被登出。
    /// </summary>
    /// <param name="parameter">目前密碼與新密碼。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>新的權杖與使用者。</returns>
    /// <response code="200">變更成功（含新權杖）。</response>
    /// <response code="400">參數驗證失敗，或目前密碼錯誤。</response>
    /// <response code="401">權杖無效。</response>
    [HttpPut("password")]
    [Authorize]
    [ProducesResponseType(typeof(AuthViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<AuthViewModel>> ChangePasswordAsync(
        [FromBody] ChangePasswordParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _changePasswordValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var email = User.FindFirstValue(JwtRegisteredClaimNames.Email);
        if (string.IsNullOrEmpty(email))
        {
            return Unauthorized();
        }

        var info = new ChangePasswordInfo
        {
            Email = email,
            CurrentPassword = parameter.CurrentPassword,
            NewPassword = parameter.NewPassword,
        };
        var changed = await _userService.ChangePasswordAsync(info, cancellationToken);
        if (changed == UserMutationResult.DemoAccountBlocked)
        {
            return DemoAccountForbidden();
        }
        if (changed != UserMutationResult.Ok)
        {
            return BadRequest(new ProblemDetails { Title = "目前密碼錯誤", Status = StatusCodes.Status400BadRequest });
        }

        // ChangePasswordAsync 已 bump 權杖版本號；此處重新簽發，新權杖將攜帶 bump 後的版本（bump 先於簽發）。
        var auth = await _authService.RefreshAsync(email, IsRememberedSession(), cancellationToken);
        if (auth is null)
        {
            return Unauthorized();
        }

        return Ok(ApiMapper.ToViewModel(auth));
    }

    /// <summary>
    /// 由登入的使用者更新自己的個人檔案（顯示名稱／電子郵件）。
    /// 電子郵件是權杖的身分鍵，成功後回發新的 JWT 與使用者資訊。
    /// </summary>
    /// <param name="parameter">新的名稱與電子郵件。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <returns>新的權杖與使用者。</returns>
    /// <response code="200">更新成功（含新權杖）。</response>
    /// <response code="400">參數驗證失敗。</response>
    /// <response code="401">權杖無效。</response>
    /// <response code="409">電子郵件已被使用。</response>
    [HttpPut("profile")]
    [Authorize]
    [ProducesResponseType(typeof(AuthViewModel), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<AuthViewModel>> UpdateProfileAsync(
        [FromBody] UpdateProfileParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _updateProfileValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var email = User.FindFirstValue(JwtRegisteredClaimNames.Email);
        if (string.IsNullOrEmpty(email))
        {
            return Unauthorized();
        }

        var result = await _userService.UpdateOwnProfileAsync(email, parameter.Name, parameter.Email, cancellationToken);
        if (result == UserMutationResult.DemoAccountBlocked)
        {
            return DemoAccountForbidden();
        }
        if (result == UserMutationResult.EmailConflict)
        {
            return Conflict(new ProblemDetails { Title = "電子郵件已被使用", Status = StatusCodes.Status409Conflict });
        }
        if (result != UserMutationResult.Ok)
        {
            return Unauthorized();
        }

        // 以新 email 重新發權杖（舊權杖的 email claim 已失效）。
        var auth = await _authService.RefreshAsync(parameter.Email, IsRememberedSession(), cancellationToken);
        if (auth is null)
        {
            return Unauthorized();
        }

        return Ok(ApiMapper.ToViewModel(auth));
    }

    /// <summary>
    /// 提出忘記密碼申請（無寄信版：申請後由管理員在使用者管理介面產生重設連結轉交）。
    /// <b>無論該電子郵件是否存在，一律回 202</b>（防帳號列舉）；回應體與狀態碼不因帳號存否而異。
    /// </summary>
    /// <param name="parameter">申請重設的電子郵件。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="202">已受理（不代表帳號存在）。</response>
    /// <response code="400">電子郵件格式不正確。</response>
    /// <response code="429">請求過於頻繁。</response>
    [HttpPost("forgot-password")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<IActionResult> ForgotPasswordAsync(
        [FromBody] ForgotPasswordParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _forgotPasswordValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        // Service 對「存在」與「不存在」的行為一致，此處一律回 202，不洩漏帳號存否。
        await _passwordResetService.RequestResetAsync(parameter.Email, cancellationToken);
        return Accepted();
    }

    /// <summary>
    /// 以重設 token 設定新密碼。驗證 token 雜湊命中、未過期、未使用後更新密碼，並使既有 JWT 失效。
    /// <b>任何失敗（查無／過期／已用）一律回同一則泛化 400</b>，不區分原因。
    /// </summary>
    /// <param name="parameter">重設 token 與新密碼。</param>
    /// <param name="cancellationToken">取消權杖。</param>
    /// <response code="204">重設成功（請以新密碼重新登入）。</response>
    /// <response code="400">參數驗證失敗，或重設連結無效／已過期／已使用。</response>
    /// <response code="429">請求過於頻繁。</response>
    [HttpPost("reset-password")]
    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<IActionResult> ResetPasswordAsync(
        [FromBody] ResetPasswordParameter parameter,
        CancellationToken cancellationToken)
    {
        var validation = await _resetPasswordValidator.ValidateAsync(parameter, cancellationToken);
        if (validation.IsValid is false)
        {
            return ValidationProblemFrom(validation);
        }

        var ok = await _passwordResetService.ResetPasswordAsync(parameter.Token, parameter.NewPassword, cancellationToken);
        if (ok is false)
        {
            // 泛化錯誤：不區分「查無／過期／已用」，避免洩漏 token 狀態。
            return BadRequest(new ProblemDetails
            {
                Title = "重設連結無效或已過期。",
                Status = StatusCodes.Status400BadRequest,
            });
        }

        return NoContent();
    }

    /// <summary>
    /// 目前的權杖是否為「記住我」的長效工作階段（取自 JWT 的 <c>rem</c> claim）。
    /// 換發權杖時沿用它，讓新權杖維持同一種效期；舊版權杖沒有這個 claim，視為 <c>false</c>。
    /// </summary>
    private bool IsRememberedSession() => User.FindFirstValue("rem") == "true";

    /// <summary>
    /// 示範帳號被拒的統一回應（403）。訊息刻意寫清楚原因，
    /// 讓試玩者知道這是刻意的展示限制、不是系統壞掉。
    /// </summary>
    private ObjectResult DemoAccountForbidden() => StatusCode(
        StatusCodes.Status403Forbidden,
        new ProblemDetails
        {
            Title = "示範帳號為唯讀展示模式",
            Detail = "這是公開的示範帳號，密碼與電子郵件不可變更，以免帳號被個別使用者鎖住。"
                     + "想擁有可自行修改的帳號請另行註冊。",
            Status = StatusCodes.Status403Forbidden,
        });
}
