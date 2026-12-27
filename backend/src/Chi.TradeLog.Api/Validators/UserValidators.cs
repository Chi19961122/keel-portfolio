using Chi.TradeLog.Api.Models.Parameters;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// 四條個人資料寫入路徑共用 users 欄位上限。登入允許內網網域，服務層會去除頭尾空白。
/// </summary>
internal static class UserProfileRules
{
    /// <summary>
    /// 登入信箱的兩側皆須有值，中間不可包含空白或額外的 @。
    /// </summary>
    internal static void UserEmail<T>(this IRuleBuilderInitial<T, string> rule)
    {
        rule.Cascade(CascadeMode.Stop)
            .NotEmpty().WithMessage("電子郵件為必填。")
            .MaximumLength(256).WithMessage("電子郵件長度過長。")
            .Matches(@"\A\s*[^\s@]+@[^\s@]+\s*\z").WithMessage("電子郵件格式不正確。");
    }

    /// <summary>
    /// 顯示名稱限 128 字元，避免資料庫拒絕整次修改。
    /// </summary>
    internal static void UserDisplayName<T>(this IRuleBuilderInitial<T, string> rule)
    {
        rule.NotEmpty().WithMessage("名稱為必填。")
            .MaximumLength(128).WithMessage("名稱長度過長。");
    }
}

/// <summary>
/// <see cref="CreateUserParameter"/> 的驗證規則。
/// </summary>
public class CreateUserParameterValidator : AbstractValidator<CreateUserParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public CreateUserParameterValidator()
    {
        RuleFor(parameter => parameter.Email).UserEmail();
        RuleFor(parameter => parameter.Name).UserDisplayName();
        RuleFor(parameter => parameter.Password!)
            .MinimumLength(8).WithMessage("密碼至少 8 碼。")
            .When(parameter => string.IsNullOrEmpty(parameter.Password) is false);
    }
}

/// <summary>
/// <see cref="RegisterParameter"/> 的驗證規則（自助註冊）。
/// email 長度對齊 <c>users.email</c> varchar(256)、displayName 對齊 <c>users.display_name</c> varchar(128)；
/// 密碼強度沿用 <see cref="ChangePasswordParameterValidator"/>／<see cref="ResetPasswordParameterValidator"/>（至少 8 碼）。
/// </summary>
public class RegisterParameterValidator : AbstractValidator<RegisterParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public RegisterParameterValidator()
    {
        RuleFor(parameter => parameter.Email).UserEmail();
        RuleFor(parameter => parameter.Password)
            .NotEmpty().WithMessage("密碼為必填。")
            .MinimumLength(8).WithMessage("密碼至少 8 碼。");
        RuleFor(parameter => parameter.DisplayName).UserDisplayName();
    }
}

/// <summary>
/// <see cref="UpdateUserParameter"/> 的驗證規則。
/// </summary>
public class UpdateUserParameterValidator : AbstractValidator<UpdateUserParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public UpdateUserParameterValidator()
    {
        RuleFor(parameter => parameter.Email).UserEmail();
        RuleFor(parameter => parameter.Name).UserDisplayName();
    }
}

/// <summary>
/// <see cref="UpdateProfileParameter"/> 的驗證規則。
/// </summary>
public class UpdateProfileParameterValidator : AbstractValidator<UpdateProfileParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public UpdateProfileParameterValidator()
    {
        RuleFor(parameter => parameter.Email).UserEmail();
        RuleFor(parameter => parameter.Name).UserDisplayName();
    }
}

/// <summary>
/// <see cref="RenameParameter"/> 的驗證規則。
/// </summary>
public class RenameParameterValidator : AbstractValidator<RenameParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public RenameParameterValidator()
    {
        RuleFor(parameter => parameter.Name)
            .NotEmpty().WithMessage("名稱為必填。")
            .MaximumLength(128).WithMessage("名稱長度過長。");
    }
}

/// <summary>
/// <see cref="ChangePasswordParameter"/> 的驗證規則。
/// </summary>
public class ChangePasswordParameterValidator : AbstractValidator<ChangePasswordParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public ChangePasswordParameterValidator()
    {
        RuleFor(parameter => parameter.CurrentPassword)
            .NotEmpty().WithMessage("目前密碼為必填。");
        RuleFor(parameter => parameter.NewPassword)
            .NotEmpty().WithMessage("新密碼為必填。")
            .MinimumLength(8).WithMessage("新密碼至少 8 碼。");
    }
}

/// <summary>
/// <see cref="ForgotPasswordParameter"/> 的驗證規則。
/// </summary>
public class ForgotPasswordParameterValidator : AbstractValidator<ForgotPasswordParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public ForgotPasswordParameterValidator()
    {
        RuleFor(parameter => parameter.Email)
            .NotEmpty().WithMessage("電子郵件為必填。")
            .EmailAddress().WithMessage("電子郵件格式不正確。");
    }
}

/// <summary>
/// <see cref="ResetPasswordParameter"/> 的驗證規則。
/// 新密碼強度規則沿用 <see cref="ChangePasswordParameterValidator"/>（至少 8 碼）。
/// </summary>
public class ResetPasswordParameterValidator : AbstractValidator<ResetPasswordParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public ResetPasswordParameterValidator()
    {
        RuleFor(parameter => parameter.Token)
            .NotEmpty().WithMessage("重設 token 為必填。");
        RuleFor(parameter => parameter.NewPassword)
            .NotEmpty().WithMessage("新密碼為必填。")
            .MinimumLength(8).WithMessage("新密碼至少 8 碼。");
    }
}
