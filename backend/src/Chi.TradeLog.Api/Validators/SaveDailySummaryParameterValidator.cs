using Chi.TradeLog.Api.Models.Parameters;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// <see cref="SaveDailySummaryParameter"/> 的驗證規則。
/// 日期由路由 <c>{date}</c> 綁定為 <c>DateOnly</c>，不合法即無法綁定（400），故此處不重複驗。
/// </summary>
public class SaveDailySummaryParameterValidator : AbstractValidator<SaveDailySummaryParameter>
{
    /// <summary>
    /// 情緒長度上限（單選 chip 文字）。
    /// </summary>
    private const int MoodMaxLength = 40;

    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public SaveDailySummaryParameterValidator()
    {
        // mood 可為 null（清除情緒）；有值時長度上限 40。
        RuleFor(parameter => parameter.Mood)
            .MaximumLength(MoodMaxLength).WithMessage($"情緒長度不可超過 {MoodMaxLength} 字。")
            .When(parameter => parameter.Mood is not null);

        // notes 與交易日記共用同一個上限（見 JournalLimits）；可為 null（清除筆記）。
        RuleFor(parameter => parameter.Notes)
            .MaximumLength(JournalLimits.NotesMaxLength)
            .WithMessage(JournalLimits.NotesTooLongMessage)
            .When(parameter => parameter.Notes is not null);
    }
}
