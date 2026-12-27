namespace Chi.TradeLog.Common;

/// <summary>
/// 同一個寫入識別碼已有結果，重送內容或目前資料狀態與原操作不符。
/// </summary>
public class WriteConflictException : Exception
{
    /// <summary>
    /// 不在錯誤中包含請求內容、使用者或原始紀錄。
    /// </summary>
    public WriteConflictException() : base("請核對已完成的寫入操作。")
    {
    }
}
