using Chi.TradeLog.Api.Models.Parameters;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// 建立個人存取金鑰參數驗證。
/// </summary>
public class CreateApiTokenParameterValidator : AbstractValidator<CreateApiTokenParameter>
{
    /// <summary>
    /// 建立驗證規則：名稱必填、去除空白後最多 64 字。
    /// </summary>
    public CreateApiTokenParameterValidator()
    {
        RuleFor(parameter => parameter.Name)
            .Must(name => string.IsNullOrWhiteSpace(name) is false).WithMessage("金鑰名稱為必填。")
            .Must(name => (name ?? string.Empty).Trim().Length <= 64).WithMessage("金鑰名稱不可超過 64 字。");
    }
}
