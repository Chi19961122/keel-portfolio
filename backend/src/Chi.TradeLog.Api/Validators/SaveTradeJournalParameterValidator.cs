using Chi.TradeLog.Api.Models.Parameters;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// <see cref="SaveTradeJournalParameter"/> 的驗證規則。notes 上限沿用 <see cref="JournalLimits"/>，
/// 與每日總結共用同一組值。
/// </summary>
public class SaveTradeJournalParameterValidator : AbstractValidator<SaveTradeJournalParameter>
{
    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public SaveTradeJournalParameterValidator()
    {
        RuleFor(parameter => parameter.Notes)
            .NotNull().WithMessage("筆記內容不得為 null（清空請送空字串）。")
            .MaximumLength(JournalLimits.NotesMaxLength)
            .WithMessage(JournalLimits.NotesTooLongMessage);

        RuleFor(parameter => parameter.Emotions)
            .NotNull().WithMessage("情緒標籤不得為 null（無情緒請送空陣列）。");

        RuleFor(parameter => parameter.Mistakes)
            .NotNull().WithMessage("錯誤檢討清單不得為 null（無項目請送空陣列）。");
    }
}
