using Chi.TradeLog.Api.Models.Parameters;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// 讓所有交易寫入路徑拒絕相同的無效欄位，避免進入資料庫後才被捨入。
/// </summary>
public abstract class TradeFieldsValidator<T> : AbstractValidator<T> where T : TradeFieldsParameter
{
    /// <summary>
    /// 建立交易價格、數量、金額與時間驗證規則。
    /// </summary>
    protected TradeFieldsValidator()
    {
        RuleFor(row => row.Sym).NotEmpty().WithMessage("商品代號為必填。")
            .MaximumLength(32).WithMessage("商品代號不可超過 32 字元。");
        RuleFor(row => row.Side).Must(side => side is "Long" or "Short").WithMessage("方向只能是 Long 或 Short。");
        RuleFor(row => row.Entry).GreaterThan(0).WithMessage("進場價須大於 0。")
            .PrecisionScale(22, 8, true).WithMessage("進場價整數最多 14 位，小數最多 8 位。");
        RuleFor(row => row.Exit).GreaterThan(0).WithMessage("出場價須大於 0。")
            .PrecisionScale(22, 8, true).WithMessage("出場價整數最多 14 位，小數最多 8 位。");
        RuleFor(row => row.Qty).GreaterThan(0).WithMessage("數量須大於 0。");
        RuleFor(row => row.Date).Must(date => date != default).WithMessage("交易日期為必填。");
        RuleFor(row => row.Pnl).PrecisionScale(18, 2, true).WithMessage("損益最多保留兩位小數。");
        RuleFor(row => row.Charges).GreaterThanOrEqualTo(0m).WithMessage("費用不可為負數。")
            .PrecisionScale(18, 2, true).WithMessage("費用最多保留兩位小數。");
        RuleFor(row => row.ClosedAt)
            .Must((row, end) => row.OpenedAt is null || end is null
                || (end.Value - row.OpenedAt.Value).TotalMinutes is >= 0 and <= int.MaxValue)
            .WithMessage("請確認進出場時間與先後順序。");
        RuleFor(row => row.Notes).MaximumLength(TradeLimits.NotesMaxLength).WithMessage(TradeLimits.NotesTooLongMessage);
    }
}
