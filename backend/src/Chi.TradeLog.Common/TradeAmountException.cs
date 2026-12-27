namespace Chi.TradeLog.Common;

/// <summary>
/// 交易試算金額超過資料庫可接受的範圍。只攜帶欄位與批次位置，不帶交易內容。
/// </summary>
public class TradeAmountException : Exception
{
    /// <summary>
    /// 建立金額超出範圍的錯誤，保留原因供診斷。
    /// </summary>
    public TradeAmountException(string field, int? rowIndex, OverflowException? innerException = null)
        : base("試算金額超過可儲存範圍，請核對價格、口數與手續費。", innerException)
    {
        Field = field;
        RowIndex = rowIndex;
    }

    /// <summary>
    /// 損益或手續費的欄位名稱。
    /// </summary>
    public string Field { get; }

    /// <summary>
    /// 匯入資料列的零起算索引。單筆新增及編輯沒有索引。
    /// </summary>
    public int? RowIndex { get; }
}
