using Chi.TradeLog.Common.Models.Conditions;
using Chi.TradeLog.Common.Models.DataModels;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;

namespace Chi.TradeLog.Services.Mapping;

/// <summary>
/// 明確列出查詢條件與回傳欄位，集合另行複製，避免跨層共用可變資料。
/// </summary>
internal static class ServiceMapper
{
    /// <summary>
    /// 保留交易查詢的使用者、帳戶範圍及選填的缺筆記日期。
    /// </summary>
    internal static TradeQueryCondition ToCondition(TradeQueryInfo info) => new()
    {
        UserId = info.UserId,
        AccountIds = info.AccountIds?.ToArray() ?? [],
        MissingJournalOn = info.MissingJournalOn,
    };

    /// <summary>
    /// 保留帳本查詢的使用者與帳戶範圍。
    /// </summary>
    internal static AccountTransactionQueryCondition ToCondition(AccountTransactionQueryInfo info) => new()
    {
        UserId = info.UserId,
        AccountIds = info.AccountIds?.ToArray() ?? [],
    };

    /// <summary>
    /// 原樣傳遞交易價格、損益來源與費用，於此不重新試算。
    /// </summary>
    internal static TradeDto ToDto(TradeDataModel row) => new()
    {
        Id = row.Id,
        AccountId = row.AccountId,
        Symbol = row.Symbol,
        Side = row.Side,
        EntryPrice = row.EntryPrice,
        ExitPrice = row.ExitPrice,
        Quantity = row.Quantity,
        Pnl = row.Pnl,
        PnlSource = row.PnlSource,
        TradedOn = row.TradedOn,
        HoldingMinutes = row.HoldingMinutes,
        Tags = row.Tags?.ToArray() ?? [],
        StopLoss = row.StopLoss,
        Notes = row.Notes,
        Charges = row.Charges,
        OpenedAt = row.OpenedAt,
        ClosedAt = row.ClosedAt,
    };

    /// <summary>
    /// 保留帳本流水已入帳的金額正負號。
    /// </summary>
    internal static AccountTransactionDto ToDto(AccountTransactionDataModel row) => new()
    {
        Id = row.Id,
        AccountId = row.AccountId,
        Type = row.Type,
        Amount = row.Amount,
        OccurredOn = row.OccurredOn,
        Note = row.Note,
    };

    /// <summary>
    /// 傳遞每日總結全文，保留未填寫的情緒與筆記空值。
    /// </summary>
    internal static DailySummaryDto ToDto(DailySummaryDataModel row) => new()
    {
        EntryDate = row.EntryDate,
        Mood = row.Mood,
        Notes = row.Notes,
    };

    /// <summary>
    /// 傳遞期貨合約規格與每口費用。
    /// </summary>
    internal static InstrumentDto ToDto(InstrumentDataModel row) => new()
    {
        Symbol = row.Symbol,
        Name = row.Name,
        PointValue = row.PointValue,
        TickSize = row.TickSize,
        RoundTripFee = row.RoundTripFee,
    };

    /// <summary>
    /// 回傳金鑰清單所需的識別資訊與使用時間。
    /// </summary>
    internal static ApiTokenDto ToDto(ApiTokenDataModel row) => new()
    {
        Id = row.Id,
        Name = row.Name,
        TokenPrefix = row.TokenPrefix,
        CreatedAt = row.CreatedAt,
        LastUsedAt = row.LastUsedAt,
    };

    /// <summary>
    /// 建立通過驗證的身分，保留供授權檢查使用的示範帳號旗標。
    /// </summary>
    internal static ApiTokenIdentityDto ToDto(ApiTokenIdentityDataModel row) => new()
    {
        TokenId = row.TokenId,
        UserId = row.UserId,
        Email = row.Email,
        DisplayName = row.DisplayName,
        IsDemo = row.IsDemo,
    };
}
