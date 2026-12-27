using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Common.Models;
using Chi.TradeLog.Common.Text;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// 帳戶參數的共用驗證規則（名稱長度、方案大小範圍、階段／狀態 allowlist）。
/// allowlist 與 Service 的預設值共用 <see cref="AccountStages"/>／<see cref="AccountStatuses"/>。
/// </summary>
public static class AccountValidationRules
{
    /// <summary>
    /// 名稱長度上限（對齊 <c>accounts.name varchar(128)</c>，避免超長輸入變 500）。
    /// </summary>
    public const int MaxNameLength = 128;

    /// <summary>
    /// 方案大小上限（prop firm 方案最大約數十萬美元，此上限僅為擋離譜輸入）。
    /// </summary>
    public const decimal MaxPlanSize = 10_000_000m;

    /// <summary>
    /// 掛上名稱規則（必填且長度受限）。
    /// </summary>
    public static IRuleBuilderOptions<T, string> AccountName<T>(this IRuleBuilder<T, string> rule) =>
        rule
            .NotEmpty().WithMessage("帳戶名稱為必填。")
            .MaximumLength(MaxNameLength).WithMessage("帳戶名稱長度過長。");

    /// <summary>
    /// 掛上方案大小規則（有值時須為正數且不超過上限）。
    /// </summary>
    public static IRuleBuilderOptions<T, decimal?> PlanSize<T>(this IRuleBuilder<T, decimal?> rule) =>
        rule
            .Must(value => value is null || (value > 0 && value <= MaxPlanSize))
            .WithMessage("方案大小須大於 0 且不超過上限。")
            .Must(value => value is null || value == decimal.Round(value.Value, 2))
            .WithMessage("方案大小最多可填兩位小數。");

    /// <summary>
    /// 掛上階段 allowlist 規則（未帶值時視為不指定）。
    /// </summary>
    public static IRuleBuilderOptions<T, string?> Stage<T>(this IRuleBuilder<T, string?> rule) =>
        rule
            .Must(value => value is null || AccountStages.All.Contains(value))
            .WithMessage("帳戶階段不在允許清單內。");

    /// <summary>
    /// 掛上狀態 allowlist 規則（未帶值時視為不指定）。
    /// </summary>
    public static IRuleBuilderOptions<T, string?> Status<T>(this IRuleBuilder<T, string?> rule) =>
        rule
            .Must(value => value is null || AccountStatuses.All.Contains(value))
            .WithMessage("帳戶狀態不在允許清單內。");
}

/// <summary>
/// <see cref="CreatePlatformParameter"/> 的驗證規則。
/// </summary>
public class CreatePlatformParameterValidator : AbstractValidator<CreatePlatformParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public CreatePlatformParameterValidator()
    {
        RuleFor(parameter => parameter.Name)
            .NotEmpty().WithMessage("平台名稱為必填。")
            .MaximumLength(AccountValidationRules.MaxNameLength).WithMessage("平台名稱長度過長。");
    }
}

/// <summary>
/// <see cref="CreateAccountParameter"/> 的驗證規則。
/// </summary>
public class CreateAccountParameterValidator : AbstractValidator<CreateAccountParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public CreateAccountParameterValidator()
    {
        RuleFor(parameter => parameter.Name).AccountName();
        RuleFor(parameter => parameter.PlanSize).PlanSize();
        RuleFor(parameter => parameter.Stage).Stage();
        RuleFor(parameter => parameter.Status).Status();
    }
}

/// <summary>
/// <see cref="UpdateAccountParameter"/> 的驗證規則。
/// </summary>
public class UpdateAccountParameterValidator : AbstractValidator<UpdateAccountParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public UpdateAccountParameterValidator()
    {
        RuleFor(parameter => parameter.ClearPlanSize)
            .Must((parameter, clear) => !clear || parameter.PlanSize is null)
            .WithMessage("不可同時清除及設定方案大小。");
        RuleFor(parameter => parameter.ClearOpenedOn)
            .Must((parameter, clear) => !clear || parameter.OpenedOn is null)
            .WithMessage("不可同時清除及設定開戶日。");
        RuleFor(parameter => parameter.Name).AccountName();
        RuleFor(parameter => parameter.PlanSize).PlanSize();
        RuleFor(parameter => parameter.Stage).Stage();
        RuleFor(parameter => parameter.Status).Status();
    }
}

/// <summary>
/// <see cref="AddTagParameter"/> 的驗證規則。
/// </summary>
public class AddTagParameterValidator : AbstractValidator<AddTagParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public AddTagParameterValidator()
    {
        RuleFor(parameter => parameter.Tag)
            .NotEmpty().WithMessage("標籤名稱為必填。")
            .Must(tag => tag is null || TagText.FitsCatalog(tag.Trim())).WithMessage("標籤最多 64 個字元。");
    }
}
