namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// 交易欄位的共用限制。新增／更新／匯入三條路徑共用同一組值，
/// 分開寫死會在其中一邊被調整時無聲失去對稱。
/// </summary>
public static class TradeLimits
{
    /// <summary>
    /// 交易備註（<c>trades.notes</c>）長度上限（字元數）。
    /// <para>
    /// <b>200 的理由</b>：這個欄位的用途是「剛記完交易時補一句話」——例如
    /// 「這筆追高了」「破前高才進，結果假突破」。實務上這類單行註記是一到兩個短句，
    /// 200 字元對中文約 200 字、英文約 30–40 個詞，遠超過一句話所需。
    /// </para>
    /// <para>
    /// <b>為什麼不訂寬鬆一點</b>：需要長篇敘事時該用交易筆記（<c>trade_journals.notes</c>，
    /// 支援 HTML 與截圖）。此欄位若放寬到可以寫長文，使用者會把它當日記用，
    /// 但它在 UI 上是單行輸入、在匯出與列表中也不會換行——功能會看起來壞掉。
    /// **上限在這裡同時是產品意圖的表達，不只是防濫用。**
    /// </para>
    /// <para>
    /// <b>調降前先量真實資料分佈</b>：訂得比既有內容短，會讓使用者開啟舊交易後再也存不回去。
    /// </para>
    /// </summary>
    public const int NotesMaxLength = 200;

    /// <summary>
    /// 超過長度上限時的錯誤訊息。
    /// </summary>
    public const string NotesTooLongMessage =
        "備註長度不可超過 200 字；需要寫更長的內容請用交易日誌。";
}
