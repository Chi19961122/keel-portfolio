namespace Chi.TradeLog.Common.Models;

/// <summary>
/// 帳戶階段（stage）的允許值。與 <c>accounts.stage</c> 欄位語意一致，
/// 由 Validator 與 Service 共用，避免兩處字串各寫一份而失去單一權威。
/// </summary>
public static class AccountStages
{
    /// <summary>
    /// 評估階段（尚未取得資金帳號）。
    /// </summary>
    public const string Evaluation = "Evaluation";

    /// <summary>
    /// 資金階段（已取得 funded 帳號）。
    /// </summary>
    public const string Funded = "Funded";

    /// <summary>
    /// 允許的階段值（allowlist）。
    /// </summary>
    public static IReadOnlySet<string> All { get; } =
        new HashSet<string>(StringComparer.Ordinal) { Evaluation, Funded };
}

/// <summary>
/// 帳戶狀態（status）的允許值。與 <c>accounts.status</c> 欄位語意一致，
/// 由 Validator 與 Service 共用。
/// </summary>
public static class AccountStatuses
{
    /// <summary>
    /// 使用中。
    /// </summary>
    public const string Active = "Active";

    /// <summary>
    /// 已通過評估。
    /// </summary>
    public const string Passed = "Passed";

    /// <summary>
    /// 已爆倉（違反 drawdown 規則）。
    /// </summary>
    public const string Blown = "Blown";

    /// <summary>
    /// 已關閉。
    /// </summary>
    public const string Closed = "Closed";

    /// <summary>
    /// 允許的狀態值（allowlist）。
    /// </summary>
    public static IReadOnlySet<string> All { get; } =
        new HashSet<string>(StringComparer.Ordinal) { Active, Passed, Blown, Closed };
}
