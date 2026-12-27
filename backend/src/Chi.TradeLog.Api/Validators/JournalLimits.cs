namespace Chi.TradeLog.Api.Validators;

/// <summary>
/// 日記筆記（notes）的共用限制。交易日記與每日總結兩條路徑共用同一組值，
/// 分開寫死會在其中一邊被調整時無聲失去對稱。
/// </summary>
public static class JournalLimits
{
    /// <summary>
    /// 控制單篇筆記的字元數，為內嵌圖片及文字保留空間。
    /// 以最多四張長邊 1600px 的 JPEG（品質 0.85）與 Base64 膨脹估算。
    /// 調低上限時需先驗證既有長文是否仍能編輯。公開示範站不提供寫入。
    /// </summary>
    public const int NotesMaxLength = 8 * 1024 * 1024;

    /// <summary>
    /// 超過長度上限時的錯誤訊息。
    /// </summary>
    public const string NotesTooLongMessage = "筆記內容過長（含內嵌圖片上限約 8 MB），請減少圖片數量或縮小圖片。";
}
