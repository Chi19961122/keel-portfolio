using Chi.TradeLog.Api.Models.Parameters;
using FluentValidation;

namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// <see cref="UpdateTradeParameter"/> 的驗證規則。
/// </summary>
public class UpdateTradeParameterValidator : TradeFieldsValidator<UpdateTradeParameter>
{
    /// <summary>
    /// 帳戶 ID 長度上限，對齊 <c>accounts.id</c>／<c>trades.account_id</c> 的 <c>varchar(64)</c>。
    /// </summary>
    private const int AccountIdMaxLength = 64;

    /// <summary>
    /// 建立驗證器。
    /// </summary>
    public UpdateTradeParameterValidator()
    {
        // 帳戶 ID 是**選填**的搬移目標：不送／null／空白 ＝ 沿用原帳戶。
        // **刻意不加 NotEmpty()**——加了會讓所有不送 accountId 的既有客戶端（以及只想改價格的
        // 編輯）全部收到 400。這裡只在真的帶了值時擋掉「一定寫不進資料庫」的長度
        // （accounts.id 與 trades.account_id 皆為 varchar(64)，見 database/DATABASE_SCHEMA.md）；
        // 「這個帳戶是不是本人的」不在這一層判斷，那是 Service 的歸屬檢查（回 404，不是 400）。
        RuleFor(parameter => parameter.AccountId)
            .MaximumLength(AccountIdMaxLength)
            .WithMessage("帳戶 ID 長度不可超過 64 字元。")
            .When(parameter => string.IsNullOrWhiteSpace(parameter.AccountId) is false);
    }
}
