namespace Chi.TradeLog.Common.Models;

/// <summary>
/// 資金帳本流水類型（type）的允許值，對應 <c>account_transactions.type</c> 的 DB CHECK 約束。
/// 由 Validator 與 Service 共用：Validator 擋不合法輸入，Service 依類型決定入庫金額的正負號。
/// </summary>
public static class AccountTransactionTypes
{
    /// <summary>
    /// 評估帳號費用（買帳號成本，入庫為負值）。
    /// </summary>
    public const string EvalFee = "eval_fee";

    /// <summary>
    /// 啟用費（入庫為負值）。
    /// </summary>
    public const string ActivationFee = "activation_fee";

    /// <summary>
    /// 重置費（入庫為負值）。
    /// </summary>
    public const string ResetFee = "reset_fee";

    /// <summary>
    /// 訂閱／月費（入庫為負值）。
    /// </summary>
    public const string SubscriptionFee = "subscription_fee";

    /// <summary>
    /// 出金（入庫為正值）。
    /// </summary>
    public const string Payout = "payout";

    /// <summary>
    /// 允許的類型值（allowlist）；與 Migration 0018 的 <c>ck_account_transactions_type</c> 一致。
    /// </summary>
    public static IReadOnlySet<string> All { get; } = new HashSet<string>(StringComparer.Ordinal)
    {
        EvalFee,
        ActivationFee,
        ResetFee,
        SubscriptionFee,
        Payout,
    };

    /// <summary>
    /// 判斷該類型是否為現金流入（出金）。非出金者一律視為費用（現金流出）。
    /// </summary>
    public static bool IsInflow(string type) => string.Equals(type, Payout, StringComparison.Ordinal);
}
