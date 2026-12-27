namespace Chi.TradeLog.Common.Enums;

/// <summary>
/// 更新交易的結果類別，供 Controller 對應 HTTP 狀態碼。
/// <para>
/// **刻意用結果型別而非 exception 傳遞失敗**：本專案有統一例外處理 middleware，
/// 從 Service 拋例外跨層傳 4xx 會被它接住並變成 500——呼叫端拿到的是「伺服器壞了」，
/// 而不是一個使用者處理得了的回應。
/// </para>
/// <para>
/// 逐筆交易筆記（Migration 0029，計畫 S2）起已移除 <c>JournalConflict</c>（409）：筆記以
/// <c>trade_id</c> 綁定交易，改帳戶／商品／日期不再造成筆記鍵衝突。
/// </para>
/// </summary>
public enum UpdateTradeOutcome
{
    /// <summary>
    /// 更新成功（200）。
    /// </summary>
    Success,

    /// <summary>
    /// 找不到交易，或指定的目標帳戶不存在／不屬於目前使用者（404）。
    /// <para>
    /// 兩者共用同一個結果值是刻意的：若「別人的帳戶」與「不存在的帳戶」回應不同，
    /// 這個端點就成了帳戶存在性的 oracle（可用來列舉他人帳戶 id）。
    /// </para>
    /// </summary>
    NotFound,
}
