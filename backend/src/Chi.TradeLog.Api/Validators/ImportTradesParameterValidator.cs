using Chi.TradeLog.Api.Models.Parameters;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// <see cref="ImportTradeRow"/> 的驗證規則。
/// </summary>
public class ImportTradeRowValidator : TradeFieldsValidator<ImportTradeRow>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public ImportTradeRowValidator()
    {
        RuleFor(row => row.DestinationAccountId)
            .NotEmpty().MaximumLength(64).When(row => row.DestinationAccountId is not null);
        RuleFor(row => row.PnlSource)
            .Must((row, source) => source is null || (row.Pnl.HasValue && source is "provided" or "calculated" or "legacy"))
            .WithMessage("損益來源必須搭配明確的損益金額。");
    }
}

/// <summary>
/// <see cref="ImportTradesParameter"/> 的驗證規則。
/// </summary>
public class ImportTradesParameterValidator : AbstractValidator<ImportTradesParameter>
{
    /// <summary>
    /// 以每年 250 個交易日、每天 20 筆完整交易估算，每批最多匯入 5,000 筆。
    /// 整批寫入使用同一個 transaction，超過上限時需要拆分，避免過度占用記憶體。
    /// 此流程僅能在測試主機使用。
    /// </summary>
    public const int MaxImportRows = 5000;

    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public ImportTradesParameterValidator()
    {
        RuleFor(parameter => parameter.RequestId).NotEqual(Guid.Empty).WithMessage("請求識別碼不得為空 UUID。");
        RuleFor(parameter => parameter.AccountId).NotEmpty().WithMessage("帳戶 ID 為必填。");
        RuleFor(parameter => parameter.Trades).NotEmpty().WithMessage("至少需匯入一筆交易。");
        RuleFor(parameter => parameter.Trades)
            .Must(trades => trades is null || trades.Count <= MaxImportRows)
            .WithMessage($"單次匯入上限 {MaxImportRows} 筆，請分批匯入（例如依年份拆分）。");
        RuleForEach(parameter => parameter.Trades).NotNull().SetValidator(new ImportTradeRowValidator());
    }
}
