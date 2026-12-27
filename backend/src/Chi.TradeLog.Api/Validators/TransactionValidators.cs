using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Common.Models;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// 資金帳本流水參數的共用驗證規則（型別 allowlist、金額上限、日期、備註長度）。
/// allowlist 與資料庫 CHECK 約束共用 <see cref="AccountTransactionTypes"/>，避免兩處各寫一份。
/// </summary>
public static class TransactionValidationRules
{
    /// <summary>
    /// 金額上限（單筆）。超過此值視為輸入錯誤，避免離譜數字進帳本。
    /// </summary>
    public const decimal MaxAmount = 1_000_000m;

    /// <summary>
    /// 備註長度上限。
    /// </summary>
    public const int MaxNoteLength = 500;

    /// <summary>
    /// 掛上類型 allowlist 規則。
    /// </summary>
    public static IRuleBuilderOptions<T, string> TransactionType<T>(this IRuleBuilder<T, string> rule) =>
        rule
            .NotEmpty().WithMessage("流水類型為必填。")
            .Must(type => AccountTransactionTypes.All.Contains(type))
            .WithMessage("流水類型不在允許清單內。");

    /// <summary>
    /// 金額須為正數且不超過上限，並符合帳本科目 numeric(18,2) 的精度以免入庫時捨入。
    /// </summary>
    public static IRuleBuilderOptions<T, decimal> TransactionAmount<T>(this IRuleBuilder<T, decimal> rule) =>
        rule
            .GreaterThan(0).WithMessage("金額須大於 0（正負號由類型決定，不要自行帶負號）。")
            .LessThanOrEqualTo(MaxAmount).WithMessage("金額超過上限。")
            .Must(amount => amount == decimal.Round(amount, 2)).WithMessage("金額請精確到分，最多兩位小數。");

    /// <summary>
    /// 掛上發生日期規則（必填）。
    /// </summary>
    public static IRuleBuilderOptions<T, DateOnly> TransactionDate<T>(this IRuleBuilder<T, DateOnly> rule) =>
        rule.Must(date => date != default).WithMessage("發生日期為必填。");

    /// <summary>
    /// 掛上備註長度規則。
    /// </summary>
    public static IRuleBuilderOptions<T, string?> TransactionNote<T>(this IRuleBuilder<T, string?> rule) =>
        rule.MaximumLength(MaxNoteLength).WithMessage("備註長度過長。");
}

/// <summary>
/// <see cref="CreateTransactionParameter"/> 的驗證規則。
/// </summary>
public class CreateTransactionParameterValidator : AbstractValidator<CreateTransactionParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public CreateTransactionParameterValidator()
    {
        RuleFor(parameter => parameter.RequestId).NotEqual(Guid.Empty).WithMessage("請求識別碼不得為空 UUID。");
        RuleFor(parameter => parameter.AccountId)
            .NotEmpty().WithMessage("帳戶 ID 為必填。");

        RuleFor(parameter => parameter.Type).TransactionType();
        RuleFor(parameter => parameter.Amount).TransactionAmount();
        RuleFor(parameter => parameter.OccurredOn).TransactionDate();
        RuleFor(parameter => parameter.Note).TransactionNote();
    }
}

/// <summary>
/// <see cref="UpdateTransactionParameter"/> 的驗證規則。
/// </summary>
public class UpdateTransactionParameterValidator : AbstractValidator<UpdateTransactionParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public UpdateTransactionParameterValidator()
    {
        RuleFor(parameter => parameter.Type).TransactionType();
        RuleFor(parameter => parameter.Amount).TransactionAmount();
        RuleFor(parameter => parameter.OccurredOn).TransactionDate();
        RuleFor(parameter => parameter.Note).TransactionNote();
    }
}
