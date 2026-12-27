using Chi.TradeLog.Api.Models.Parameters;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// <see cref="CreateTradeParameter"/> 的驗證規則。
/// </summary>
public class CreateTradeParameterValidator : TradeFieldsValidator<CreateTradeParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public CreateTradeParameterValidator()
    {
        RuleFor(parameter => parameter.RequestId).NotEqual(Guid.Empty).WithMessage("請求識別碼不得為空 UUID。");
        RuleFor(parameter => parameter.AccountId)
            .NotEmpty().WithMessage("帳戶 ID 為必填。");
    }
}
