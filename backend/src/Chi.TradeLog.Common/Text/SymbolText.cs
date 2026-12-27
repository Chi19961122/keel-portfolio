using System.Text.RegularExpressions;

namespace Chi.TradeLog.Common.Text;

/// <summary>
/// 商品代號正規化的純函式（無副作用、可單元測試）。
/// <para>
/// 真實券商匯出的期貨代號常帶合約月份／交易所前綴（例如 thinkorswim 的 <c>/MNQ</c>、
/// NinjaTrader 的 <c>MNQ 09-26</c>、多數平台的 <c>MNQU6</c>），但商品規格表（見
/// <c>InstrumentDataModel</c>／前端 <c>lib/instruments.ts</c>）只收裸代號（<c>MNQ</c>）。
/// 精確比對對這些真實寫法全部落空，靜默 fallback 成 <c>point_value = 1</c>，
/// 導致期貨損益被靜默算成現貨價差（半價或更誇張的偏差）。
/// </para>
/// <para>
/// **設計原則：候選清單、依序比對、先命中先贏，不「先改寫再比對」。**
/// 先改寫的作法有機會把本來就正確的代號（<c>M6E</c>、<c>6E</c> 這種本身含數字的）改壞；
/// 候選清單法把原始（未正規化）寫法放最前面，正規化後的寫法排在後面，
/// 因此正規化永遠不會造成回歸——最壞情況只是多試幾個候選都沒中。
/// </para>
/// <para>
/// **必須與前端 <c>frontend/src/lib/instruments.ts</c> 的 <c>normalizeSymbolCandidates</c>
/// 完全鏡射**（同樣的候選產生順序、同樣的月份碼正則）——這是本專案「前後端計算鏡射」不變量
/// 在代號正規化這個子問題上的體現，兩邊各自有一份內容相同的測試表釘住。
/// </para>
/// </summary>
public static partial class SymbolText
{
    // 期貨合約月份字母（CME 標準）：F=1月 G=2月 H=3月 J=4月 K=5月 M=6月 N=7月 Q=8月 U=9月 V=10月 X=11月 Z=12月。
    // 後接 1–2 位數字才視為月份碼（例如 U6、Z25），單獨一個月份字母（如 MNQ 結尾的 Q）不算。
    [GeneratedRegex(@"^(.+?)[FGHJKMNQUVXZ]\d{1,2}$")]
    private static partial Regex MonthCodeSuffixRegex();

    /// <summary>
    /// 去掉結尾的合約月份碼（月份字母＋1–2 位數字）；不符合就原樣回傳。
    /// </summary>
    private static string StripMonthCode(string symbol)
    {
        var match = MonthCodeSuffixRegex().Match(symbol);
        return match.Success ? match.Groups[1].Value : symbol;
    }

    /// <summary>
    /// 由使用者輸入的原始代號，依序產生候選清單供比對商品規格。
    /// <para>
    /// 順序（第一個對到已知商品規格的候選即勝出，呼叫端逐一比對）：
    /// </para>
    /// <list type="number">
    /// <item><description><c>trim().ToUpperInvariant()</c> 原樣</description></item>
    /// <item><description>去掉開頭的 <c>/</c>（thinkorswim：<c>/MNQ</c>）</description></item>
    /// <item><description>取第一個空白之前的部分（NinjaTrader：<c>MNQ 09-26</c>）</description></item>
    /// <item><description>去掉結尾的合約月份碼（<c>MNQU6</c>、<c>MESZ25</c>）</description></item>
    /// <item><description>上述組合（例如 <c>/MNQU6</c> 需要「去斜線」＋「去月份碼」）</description></item>
    /// </list>
    /// 回傳值已去重，保留產生順序（<see cref="System.Collections.Generic.HashSet{T}"/> 的插入順序）。
    /// </summary>
    public static IReadOnlyList<string> NormalizeCandidates(string raw)
    {
        var clean = raw.Trim().ToUpperInvariant();
        var bases = new List<string>();
        void Add(string s)
        {
            if (s.Length > 0 && bases.Contains(s) is false)
            {
                bases.Add(s);
            }
        }

        Add(clean);
        var noSlash = clean.StartsWith('/') ? clean[1..] : clean;
        Add(noSlash);
        var firstToken = clean.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries) is { Length: > 0 } parts
            ? parts[0]
            : clean;
        Add(firstToken);
        var firstTokenNoSlash = firstToken.StartsWith('/') ? firstToken[1..] : firstToken;
        Add(firstTokenNoSlash);

        // 上面四個候選各自再嘗試去掉月份碼（涵蓋「去斜線／取首段」＋「去月份碼」的組合，例如 /MNQU6）。
        foreach (var s in bases.ToArray())
        {
            Add(StripMonthCode(s));
        }

        return bases;
    }
}
