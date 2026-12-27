using Chi.TradeLog.Common.Enums;

namespace Chi.TradeLog.Common.Models.Dtos;

/// <summary>
/// 建立個人存取金鑰的結果（Dto）。
/// </summary>
public class CreateApiTokenResult
{
    /// <summary>
    /// 結果類型。
    /// </summary>
    public CreateApiTokenOutcome Outcome { get; init; }

    /// <summary>
    /// 新建立的金鑰；未建立時為 <c>null</c>。
    /// </summary>
    public ApiTokenDto? Token { get; init; }

    /// <summary>
    /// 金鑰明文，只在建立當下回傳一次，不落庫、不進 log；未建立時為 <c>null</c>。
    /// </summary>
    public string? PlainText { get; init; }
}
