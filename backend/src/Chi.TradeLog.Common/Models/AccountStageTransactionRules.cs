namespace Chi.TradeLog.Common.Models;

/// <summary>
/// 帳戶階段（stage）與資金帳本流水類型（type）的相容規則。
/// </summary>
public static class AccountStageTransactionRules
{
    /// <summary>
    /// 判斷該類型的流水是否可記在該階段的帳戶上。
    /// <para>
    /// <b>目前只擋一種組合：評估中（Evaluation）的帳戶不得記錄出金（payout）。</b>
    /// 出金是通過評估、取得資助帳戶之後才會發生的事；帳戶若真的出過金，其 stage 就會是
    /// <c>Funded</c>。所以「Evaluation ＋ payout」在現實中不存在，一定是使用者選錯帳戶或選錯類型。
    /// </para>
    /// <para>
    /// <b>為什麼其餘組合一律放行（這是刻意的，不是漏掉）</b>：
    /// <c>accounts.stage</c> 記的是**當前**階段，而流水是**歷史**紀錄。一個現在是 Funded 的帳戶，
    /// 先前必然經歷過評估階段，因此它身上出現評估費、重置費、訂閱費都是完全合法的歷史成本；
    /// 依當前 stage 去擋這些費用，會讓使用者無法補記自己真的付過的錢——那是把記帳工具弄壞。
    /// </para>
    /// <para>
    /// 另外兩個具體理由：(1) 啟用費是「通過評估、轉為資助帳戶」時支付的，使用者很可能先記帳
    /// 再改 stage，依 stage 擋會誤傷合理的輸入順序；(2) 部分 prop firm 對資助帳戶仍收月費或
    /// 行情資料費，所以 Funded 帳戶出現訂閱費並不反常。
    /// </para>
    /// </summary>
    public static bool IsAllowed(string stage, string type)
    {
        var isEvaluation = string.Equals(stage, AccountStages.Evaluation, StringComparison.Ordinal);
        var isPayout = string.Equals(type, AccountTransactionTypes.Payout, StringComparison.Ordinal);

        return (isEvaluation && isPayout) is false;
    }
}
