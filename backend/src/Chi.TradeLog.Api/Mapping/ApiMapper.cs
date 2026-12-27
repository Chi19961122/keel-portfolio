using Chi.TradeLog.Api.Models.Parameters;
using Chi.TradeLog.Api.Models.ViewModels;
using Chi.TradeLog.Common.Models.Dtos;
using Chi.TradeLog.Common.Models.InfoModels;

namespace Chi.TradeLog.Api.Mapping;

/// <summary>
/// API 請求轉換成服務層輸入，服務層結果轉換成對外回應。
/// 使用者身分和路由上的識別碼由呼叫端提供，不從請求本文推導。
/// </summary>
public static class ApiMapper
{
    /// <summary>
    /// 複製交易查詢的帳戶清單。
    /// </summary>
    public static TradeQueryInfo ToInfo(TradeQueryParameter source) => new()
    {
        AccountIds = source.AccountIds?.ToArray() ?? [],
    };

    /// <summary>
    /// 新增交易時，省略標籤代表空清單。
    /// </summary>
    public static SaveTradeInfo ToInfo(CreateTradeParameter source) =>
        TradeFields(source, source.AccountId, source.Tags ?? []);

    /// <summary>
    /// 編輯時，省略標籤保留舊值，傳空陣列才會清除標籤。
    /// </summary>
    public static SaveTradeInfo ToInfo(UpdateTradeParameter source) =>
        TradeFields(source, source.AccountId ?? string.Empty, source.Tags,
            recalculatePnl: source.RecalculatePnl, replaceTimes: source.ReplaceTimes);

    /// <summary>
    /// 匯入時保留損益來源。空的目的帳戶讓服務層套用該批次的預設帳戶。
    /// </summary>
    public static SaveTradeInfo ToInfo(ImportTradeRow source) =>
        TradeFields(source, source.DestinationAccountId ?? string.Empty, source.Tags ?? [], pnlSource: source.PnlSource);

    /// <summary>
    /// 三種交易寫入共用的欄位。時間與損益皆保留輸入值，衍生欄位由服務層處理。
    /// </summary>
    private static SaveTradeInfo TradeFields(
        TradeFieldsParameter source, string accountId, string[]? tags,
        bool recalculatePnl = false, bool replaceTimes = false, string? pnlSource = null) => new()
    {
        AccountId = accountId,
        Sym = source.Sym,
        Side = source.Side,
        Entry = source.Entry,
        Exit = source.Exit,
        Qty = source.Qty,
        TradedOn = source.Date,
        Tags = tags?.ToArray(),
        Notes = source.Notes,
        Pnl = source.Pnl,
        PnlSource = pnlSource,
        RecalculatePnl = recalculatePnl,
        ReplaceTimes = replaceTimes,
        Charges = source.Charges,
        OpenedAt = source.OpenedAt,
        ClosedAt = source.ClosedAt,
    };

    /// <summary>
    /// 交易回應使用前端欄位名稱。以字串傳遞長整數識別碼，避免瀏覽器遺失精度。
    /// </summary>
    public static TradeViewModel ToViewModel(TradeDto source) => new()
    {
        Id = source.Id.ToString(),
        AccountId = source.AccountId,
        Sym = source.Symbol,
        Side = source.Side,
        Pnl = source.Pnl,
        PnlSource = source.PnlSource,
        Entry = source.EntryPrice,
        Exit = source.ExitPrice,
        Qty = source.Quantity,
        Date = source.TradedOn,
        Tags = source.Tags?.ToArray() ?? [],
        HoldingMinutes = source.HoldingMinutes,
        StopLoss = source.StopLoss,
        Notes = source.Notes,
        Charges = source.Charges,
        OpenedAt = source.OpenedAt,
        ClosedAt = source.ClosedAt,
    };

    /// <summary>
    /// 轉換交易筆記內容。交易識別碼僅由呼叫端自路由帶入。
    /// </summary>
    public static SaveTradeJournalInfo ToInfo(SaveTradeJournalParameter source) => new()
    {
        Notes = source.Notes,
        Emotions = source.Emotions?.ToArray() ?? [],
        Mistakes = source.Mistakes?.ToArray() ?? [],
    };

    /// <summary>
    /// 單筆筆記包含完整內容。
    /// </summary>
    public static TradeJournalViewModel ToViewModel(TradeJournalDto source) => new()
    {
        TradeId = source.TradeId.ToString(),
        Notes = source.Notes,
        Emotions = source.Emotions?.ToArray() ?? [],
        Mistakes = source.Mistakes?.ToArray() ?? [],
    };

    /// <summary>
    /// 筆記清單只回傳摘要、截斷狀態與截圖數量。
    /// </summary>
    public static TradeJournalSummaryViewModel ToViewModel(TradeJournalSummaryDto source) => new()
    {
        TradeId = source.TradeId.ToString(),
        AccountId = source.AccountId,
        Symbol = source.Symbol,
        Date = source.Date,
        NoteSnippet = source.NoteSnippet,
        NoteTruncated = source.NoteTruncated,
        ScreenshotCount = source.ScreenshotCount,
        Emotions = source.Emotions?.ToArray() ?? [],
        Mistakes = source.Mistakes?.ToArray() ?? [],
    };

    /// <summary>
    /// 匯出時使用完整筆記，對應匯出交易的字串識別碼。
    /// </summary>
    public static TradeJournalExportViewModel ToExportViewModel(TradeJournalSummaryDto source) => new()
    {
        TradeId = source.TradeId.ToString(),
        AccountId = source.AccountId,
        Symbol = source.Symbol,
        Date = source.Date,
        Notes = source.Notes,
        Emotions = source.Emotions?.ToArray() ?? [],
        Mistakes = source.Mistakes?.ToArray() ?? [],
    };

    /// <summary>
    /// 每日總結的日期由路由決定。
    /// </summary>
    public static SaveDailySummaryInfo ToInfo(SaveDailySummaryParameter source) => new()
    {
        Mood = source.Mood,
        Notes = source.Notes,
    };

    /// <summary>
    /// 轉換指定日期的完整總結。
    /// </summary>
    public static DailySummaryViewModel ToViewModel(DailySummaryDto source) => new()
    {
        EntryDate = source.EntryDate,
        Mood = source.Mood,
        Notes = source.Notes,
    };

    /// <summary>
    /// 轉換每日總結清單的摘要與截圖數量。
    /// </summary>
    public static DailySummaryListItemViewModel ToViewModel(DailySummaryListItemDto source) => new()
    {
        EntryDate = source.EntryDate,
        Mood = source.Mood,
        NoteSnippet = source.NoteSnippet,
        NoteTruncated = source.NoteTruncated,
        ScreenshotCount = source.ScreenshotCount,
    };

    /// <summary>
    /// 轉換新增平台的名稱。
    /// </summary>
    public static CreatePlatformInfo ToInfo(CreatePlatformParameter source) => new()
    {
        Name = source.Name,
    };

    /// <summary>
    /// 新增帳戶的所屬平台由路由決定。
    /// </summary>
    public static CreateAccountInfo ToInfo(CreateAccountParameter source) => new()
    {
        Name = source.Name,
        PlanSize = source.PlanSize,
        Stage = source.Stage,
        Status = source.Status,
        OpenedOn = source.OpenedOn,
    };

    /// <summary>
    /// 保留帳戶欄位的清空指示，以及未指定封存狀態的空值。
    /// </summary>
    public static UpdateAccountInfo ToInfo(UpdateAccountParameter source) => new()
    {
        Name = source.Name,
        PlanSize = source.PlanSize,
        ClearPlanSize = source.ClearPlanSize,
        Stage = source.Stage,
        Status = source.Status,
        OpenedOn = source.OpenedOn,
        ClearOpenedOn = source.ClearOpenedOn,
        Archived = source.Archived,
    };

    /// <summary>
    /// 轉換帳戶及封存時間。
    /// </summary>
    public static AccountViewModel ToViewModel(AccountDto source) => new()
    {
        Id = source.Id,
        Name = source.Name,
        PlanSize = source.PlanSize,
        Stage = source.Stage,
        Status = source.Status,
        OpenedOn = source.OpenedOn,
        ArchivedAt = source.ArchivedAt,
    };

    /// <summary>
    /// 依原順序轉換平台內的帳戶。
    /// </summary>
    public static PlatformViewModel ToViewModel(PlatformDto source) => new()
    {
        Id = source.Id,
        Name = source.Name,
        Accounts = source.Accounts?.Select(ToViewModel).ToArray() ?? [],
    };

    /// <summary>
    /// 轉換平台、帳戶與標籤。
    /// </summary>
    public static SettingsViewModel ToViewModel(SettingsDto source) => new()
    {
        Platforms = source.Platforms?.Select(ToViewModel).ToArray() ?? [],
        Tags = source.Tags?.ToArray() ?? [],
    };

    /// <summary>
    /// 保留商品的點值、最小跳動與來回費用。
    /// </summary>
    public static InstrumentViewModel ToViewModel(InstrumentDto source) => new()
    {
        Symbol = source.Symbol,
        Name = source.Name,
        PointValue = source.PointValue,
        TickSize = source.TickSize,
        RoundTripFee = source.RoundTripFee,
    };

    /// <summary>
    /// 轉換資金帳本查詢的帳戶範圍。
    /// </summary>
    public static AccountTransactionQueryInfo ToInfo(TransactionQueryParameter source) => new()
    {
        AccountIds = source.AccountIds?.ToArray() ?? [],
    };

    /// <summary>
    /// 新增資金流水時指定帳戶。
    /// </summary>
    public static SaveAccountTransactionInfo ToInfo(CreateTransactionParameter source) => new()
    {
        AccountId = source.AccountId,
        Type = source.Type,
        Amount = source.Amount,
        OccurredOn = source.OccurredOn,
        Note = source.Note,
    };

    /// <summary>
    /// 更新資金流水時沿用原帳戶。
    /// </summary>
    public static SaveAccountTransactionInfo ToInfo(UpdateTransactionParameter source) => new()
    {
        Type = source.Type,
        Amount = source.Amount,
        OccurredOn = source.OccurredOn,
        Note = source.Note,
    };

    /// <summary>
    /// 以字串傳遞資金流水識別碼。
    /// </summary>
    public static AccountTransactionViewModel ToViewModel(AccountTransactionDto source) => new()
    {
        Id = source.Id.ToString(),
        AccountId = source.AccountId,
        Type = source.Type,
        Amount = source.Amount,
        OccurredOn = source.OccurredOn,
        Note = source.Note,
    };

    /// <summary>
    /// 轉換登入者的公開資料。
    /// </summary>
    public static UserViewModel ToViewModel(UserDto source) => new()
    {
        Name = source.Name,
        Email = source.Email,
        IsAdmin = source.IsAdmin,
    };

    /// <summary>
    /// 轉換登入與換發結果。
    /// </summary>
    public static AuthViewModel ToViewModel(AuthResultDto source) => new()
    {
        Token = source.Token,
        User = ToViewModel(source.User),
    };

    /// <summary>
    /// 轉換註冊欄位。
    /// </summary>
    public static RegisterUserInfo ToInfo(RegisterParameter source) => new()
    {
        Email = source.Email,
        Password = source.Password,
        DisplayName = source.DisplayName,
    };

    /// <summary>
    /// 保留管理員是否指定初始密碼的差別。
    /// </summary>
    public static CreateUserInfo ToInfo(CreateUserParameter source) => new()
    {
        Email = source.Email,
        Name = source.Name,
        Password = source.Password,
    };

    /// <summary>
    /// 轉換管理員編輯使用者的欄位。
    /// </summary>
    public static UpdateUserInfo ToInfo(UpdateUserParameter source) => new()
    {
        Name = source.Name,
        Email = source.Email,
        IsAdmin = source.IsAdmin,
    };

    /// <summary>
    /// 管理清單中的使用者識別碼沿用數值型別。
    /// </summary>
    public static UserSummaryViewModel ToViewModel(UserSummaryDto source) => new()
    {
        Id = source.Id,
        Name = source.Name,
        Email = source.Email,
        IsAdmin = source.IsAdmin,
    };

    /// <summary>
    /// 建立使用者時傳回暫時密碼與帳號摘要。
    /// </summary>
    public static CreateUserResultViewModel ToViewModel(CreateUserResultDto source) => new()
    {
        User = ToViewModel(source.User),
        TemporaryPassword = source.TemporaryPassword,
    };

    /// <summary>
    /// 轉換密碼重設申請。
    /// </summary>
    public static ResetRequestViewModel ToViewModel(ResetRequestDto source) => new()
    {
        UserId = source.UserId,
        Email = source.Email,
        DisplayName = source.DisplayName,
        RequestedAt = source.RequestedAt,
    };

    /// <summary>
    /// 轉換重設連結的權杖與有效期限。
    /// </summary>
    public static ResetLinkViewModel ToViewModel(ResetLinkDto source) => new()
    {
        Token = source.Token,
        ExpiresAt = source.ExpiresAt,
    };

    /// <summary>
    /// 金鑰清單只顯示前綴與使用資訊。
    /// </summary>
    public static ApiTokenViewModel ToViewModel(ApiTokenDto source) => new()
    {
        Id = source.Id,
        Name = source.Name,
        TokenPrefix = source.TokenPrefix,
        CreatedAt = source.CreatedAt,
        LastUsedAt = source.LastUsedAt,
    };

    /// <summary>
    /// 保留授權請求各個選填欄位的原值。
    /// </summary>
    public static OAuthAuthorizationRequestInfo ToInfo(OAuthAuthorizeParameter source) => new()
    {
        ResponseType = source.ResponseType,
        ClientId = source.ClientId,
        RedirectUri = source.RedirectUri,
        CodeChallenge = source.CodeChallenge,
        CodeChallengeMethod = source.CodeChallengeMethod,
        Scope = source.Scope,
        Resource = source.Resource,
        State = source.State,
    };

    /// <summary>
    /// 轉換授權碼交換或換發請求。
    /// </summary>
    public static OAuthTokenRequestInfo ToInfo(OAuthTokenParameter source) => new()
    {
        GrantType = source.GrantType,
        Code = source.Code,
        RedirectUri = source.RedirectUri,
        ClientId = source.ClientId,
        CodeVerifier = source.CodeVerifier,
        RefreshToken = source.RefreshToken,
        Resource = source.Resource,
    };

    /// <summary>
    /// 授權預覽包含客戶端資訊、授權範圍及可能的錯誤。
    /// </summary>
    public static OAuthAuthorizationPreviewViewModel ToViewModel(OAuthAuthorizationPreviewDto source) => new()
    {
        IsValid = source.IsValid,
        Error = source.Error,
        ErrorDescription = source.ErrorDescription,
        ErrorRedirectUrl = source.ErrorRedirectUrl,
        ClientName = source.ClientName,
        ClientHost = source.ClientHost,
        RedirectHost = source.RedirectHost,
        IsLoopbackRedirect = source.IsLoopbackRedirect,
        Scopes = source.Scopes?.ToArray() ?? [],
    };

    /// <summary>
    /// 轉換已授權的應用程式與授權範圍。
    /// </summary>
    public static OAuthGrantViewModel ToViewModel(OAuthGrantDto source) => new()
    {
        Id = source.Id,
        ClientName = source.ClientName,
        ClientHost = source.ClientHost,
        Scopes = source.Scopes?.ToArray() ?? [],
        CreatedAt = source.CreatedAt,
        LastUsedAt = source.LastUsedAt,
    };
}
