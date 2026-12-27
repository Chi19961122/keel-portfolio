using System.Text.Json;
using Chi.TradeLog.Services.Sanitization;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Sanitization;

/// <summary>
/// 前後端消毒器的跨邊一致性測試，讀取兩邊共用的 <c>docs/sanitizer-vectors.json</c>。
/// <para>
/// 這份 fixture 的 <c>expected</c> 是**前端 DOMPurify 在產生當下的實跑輸出**（非手打）。
/// 後端跑同一份 input，語意必須一致；權威白名單清單見 <c>docs/ENGINEERING_SYSTEM.md</c> 2.5。
/// </para>
/// <para>
/// 驗三件事：(1) 後端輸出 == fixture 記錄的前端輸出；(2) 各自冪等 <c>be(be(x)) == be(x)</c>；
/// (3) 跨邊收斂 <c>be(fe(x)) == be(x)</c>——資料實際會走「前端消毒 → 存 → 後端消毒」，
/// 這條不成立，日記就會在每次開關之間慢慢腐爛。
/// </para>
/// <para>
/// ⚠️ <b>本測試證明的是「後端行為 == fixture 記錄的值」，不是「後端行為 == 前端當前行為」。</b>
/// 兩者只在 fixture 仍為最新時等價，而**目前沒有任何東西保證這件事**：
/// 前端 <c>sanitizeNotes.test.ts</c> 的期望值是各自硬寫的，它只在註解裡提到與本 fixture「同源」，
/// 並沒有讀取本檔比對。因此可能發生：有人改白名單 → 前端測試紅 → 更新前端硬寫的期望值 →
/// **忘記重新產生 fixture** → 前端綠、本測試也綠，而兩份實作其實已經分歧。
/// </para>
/// <para>
/// 也就是說本測試綠**只保證後端沒有單獨漂移**；「兩邊一致」還需要有東西守住 fixture 的新鮮度
/// （前端加測試逐條斷言 <c>sanitizeNotes(input) === expected</c>）。在那補上之前，
/// 白名單有任何變動時，**必須人工重新產生 fixture**，不能只更新前端的硬寫期望值。
/// </para>
/// </summary>
public class SanitizerCrossStackTests
{
    private readonly NotesSanitizer _sanitizer = new();

    private static readonly JsonDocument Fixture = LoadFixture();

    /// <summary>
    /// 由測試組件位置往上找 repo 根目錄，載入共用向量檔並檢查版本。
    /// <para>
    /// <b>缺檔或版本過舊一律拋例外，不改成略過</b>：略過會讓「跨邊一致性根本沒被驗證」
    /// 看起來像綠燈，那比紅燈危險得多。
    /// </para>
    /// </summary>
    private static JsonDocument LoadFixture()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, "docs", "sanitizer-vectors.json");
            if (File.Exists(candidate))
            {
                var document = JsonDocument.Parse(File.ReadAllText(candidate));
                EnsureSupportedSchema(document, candidate);
                return document;
            }
            directory = directory.Parent;
        }

        throw new FileNotFoundException(
            "找不到 docs/sanitizer-vectors.json。這份 fixture 由前端產生並與後端共用，" +
            "是跨邊一致性的唯一權威來源；缺檔代表 repo 不完整，不要改成略過測試。");
    }

    /// <summary>
    /// 確認 fixture 至少為 v2（含 <c>parserVectors</c> 與 <c>divergent</c> 兩段）。
    /// v1 缺這兩段，直接取用會拋出難以理解的 <c>KeyNotFoundException</c>，
    /// 因此在這裡先給出「該怎麼修」的訊息。
    /// </summary>
    private static void EnsureSupportedSchema(JsonDocument document, string path)
    {
        var hasParserVectors = document.RootElement.TryGetProperty("parserVectors", out _);
        var hasDivergent = document.RootElement.TryGetProperty("divergent", out _);
        if (hasParserVectors && hasDivergent)
        {
            return;
        }

        var schema = document.RootElement.TryGetProperty("$schema", out var s) ? s.GetString() : "(無)";
        throw new InvalidOperationException(
            $"共用 fixture 版本過舊：{path}（$schema = {schema}）。" +
            "缺少 parserVectors／divergent 兩段——那是 parser 決定型向量與 noscript 已知差異的記錄，" +
            "少了它們跨邊一致性只驗到一半。請把前端的 fixture v2 合併進本分支後再跑；" +
            "**不要改成略過或降級成 v1**，那等於讓沒被驗證的部分看起來是綠的。");
    }

    public static TheoryData<string, string, string> MainVectors() => Read("vectors");

    public static TheoryData<string, string, string> ParserVectors()
    {
        var data = new TheoryData<string, string, string>();
        foreach (var item in Fixture.RootElement.GetProperty("parserVectors").GetProperty("agreed").EnumerateArray())
        {
            data.Add(
                item.GetProperty("id").GetString()!,
                item.GetProperty("input").GetString()!,
                item.GetProperty("expected").GetString()!);
        }
        return data;
    }

    private static TheoryData<string, string, string> Read(string section)
    {
        var data = new TheoryData<string, string, string>();
        foreach (var item in Fixture.RootElement.GetProperty(section).EnumerateArray())
        {
            data.Add(
                item.GetProperty("id").GetString()!,
                item.GetProperty("input").GetString()!,
                item.GetProperty("expected").GetString()!);
        }
        return data;
    }

    /// <summary>
    /// 主向量：後端輸出必須與前端實跑輸出逐字元相同。
    /// </summary>
    [Theory]
    [MemberData(nameof(MainVectors))]
    public void Backend_MatchesFrontendOutput(string id, string input, string frontendExpected)
    {
        _sanitizer.Sanitize(input).Should().Be(
            frontendExpected,
            "向量 {0} 的前後端輸出必須一致（前端輸出為 DOMPurify 實跑結果）", id);
    }

    /// <summary>
    /// parser 決定型向量：結果由 HTML parser 決定而非白名單決定。
    /// <c>head</c>／<c>svg</c> 都在「連內容一起丟」清單裡、內容卻活著，因為 parser 在消毒器
    /// 走訪前就把子節點搬出去了；<c>video</c> 是對照組（子節點沒被搬走，就照清單丟）。
    /// <b>看清單會得到錯誤結論，請勿「照清單修正」</b>——見 ENGINEERING_SYSTEM 2.5。
    /// </summary>
    [Theory]
    [MemberData(nameof(ParserVectors))]
    public void Backend_MatchesFrontend_OnParserDeterminedVectors(string id, string input, string frontendExpected)
    {
        _sanitizer.Sanitize(input).Should().Be(frontendExpected, "parser 向量 {0}", id);
    }

    /// <summary>
    /// 後端冪等：<c>be(be(x)) == be(x)</c>。
    /// </summary>
    [Theory]
    [MemberData(nameof(MainVectors))]
    public void Backend_IsIdempotent(string id, string input, string frontendExpected)
    {
        _ = frontendExpected;
        var once = _sanitizer.Sanitize(input);
        _sanitizer.Sanitize(once).Should().Be(once, "向量 {0} 必須冪等", id);
    }

    /// <summary>
    /// 跨邊收斂：<c>be(fe(x)) == be(x)</c>。這是真實資料路徑
    /// （前端消毒 → 存 → 後端消毒），不成立就會每次開關腐爛一點。
    /// </summary>
    [Theory]
    [MemberData(nameof(MainVectors))]
    public void CrossStack_ConvergesInOnePass(string id, string input, string frontendExpected)
    {
        _sanitizer.Sanitize(frontendExpected).Should().Be(
            _sanitizer.Sanitize(input),
            "向量 {0}：be(fe(x)) 必須等於 be(x)", id);
    }

    /// <summary>
    /// <c>noscript</c>：**已知且經雙邊實測後刻意接受的差異**，不是待修的 bug。
    /// <para>
    /// 範圍是 noscript 內的**所有內容型別**（純文字／inline／區塊級）。根因是兩邊 parser 的
    /// scripting flag 不同：前端經 <c>DOMParser</c>（inert document、scripting disabled），
    /// 子節點被搬到 noscript 外、消毒器看到時已無子樹可丟；後端 AngleSharp 是 scripting enabled，
    /// 子節點是單一原始文字節點。
    /// </para>
    /// <para>
    /// <b>兩邊都收不了（皆已實測）</b>：前端 <c>noscript.innerHTML === ""</c>，hook 無從施力；
    /// 後端拿掉「連內容一起丟」之後，除純文字與空標籤外全變成畫面可見的跳脫字串
    /// （連 <c>&lt;script&gt;</c> 也是），是更難看的新分歧。硬收只能靠字串預處理，
    /// 那個預處理本身會變成新的、沒人審過的風險來源。
    /// </para>
    /// <para>
    /// <b>不要把這條測試改成「兩邊相等」</b>——那會逼出上述的字串預處理。詳見
    /// ENGINEERING_SYSTEM 2.5「已知且刻意接受的差異」。
    /// </para>
    /// </summary>
    [Fact]
    public void Noscript_DivergenceMatchesRecordedExpectation()
    {
        var cases = Fixture.RootElement.GetProperty("divergent").GetProperty("cases");
        foreach (var item in cases.EnumerateArray())
        {
            var id = item.GetProperty("id").GetString()!;
            var input = item.GetProperty("input").GetString()!;
            var recordedBackend = item.GetProperty("backend").GetString()!;

            // 斷言後端符合 fixture 記錄的值，而非「與前端相同」：
            // 差異本身是被記錄下來的決議，後端行為若改變才是回歸。
            _sanitizer.Sanitize(input).Should().Be(
                recordedBackend,
                "noscript 差異案例 {0} 的後端行為必須維持 fixture 記錄的值", id);
        }
    }

    /// <summary>
    /// 安全性佐證：前端保留 noscript 內容時，並未連帶保留任何危險物
    /// （其 <c>&lt;script&gt;</c> 兩邊皆為空、遠端 img 兩邊皆被拔 src）。
    /// 這條的存在是為了讓後人知道**這個差異沒有安全含意**，不必急著硬收。
    /// </summary>
    [Fact]
    public void Noscript_Divergence_CarriesNoSecurityImpact()
    {
        _sanitizer.Sanitize("<noscript><script>alert(1)</script></noscript>").Should().BeEmpty();
        _sanitizer.Sanitize("<noscript><img src=\"https://evil/x.gif\"></noscript>").Should().BeEmpty();

        // 前端那側保留內容，但內層一樣逐一過白名單——以前端記錄值佐證。
        var cases = Fixture.RootElement.GetProperty("divergent").GetProperty("cases");
        foreach (var item in cases.EnumerateArray())
        {
            var frontend = item.GetProperty("frontend").GetString()!;
            frontend.Should().NotContain("<script");
            frontend.Should().NotContain("src=\"https://");
        }
    }

    /// <summary>
    /// 真實截圖長度的 round-trip：實際 data URI 有數十萬字元，
    /// 短假字串測不出屬性序列化與編碼轉換的問題（截圖遺失是使用者看得到的災難）。
    /// </summary>
    [Fact]
    public void LargeVector_SurvivesRoundTripVerbatim()
    {
        var large = Fixture.RootElement.GetProperty("largeVector");
        var sourceFile = large.GetProperty("sourceFile").GetString()!;
        var mime = large.GetProperty("mime").GetString()!;

        var path = ResolveRepoPath(sourceFile);
        var base64 = Convert.ToBase64String(File.ReadAllBytes(path));

        var input = large.GetProperty("inputTemplate").GetString()!
            .Replace("{mime}", mime).Replace("{base64}", base64);
        var expected = large.GetProperty("expectedTemplate").GetString()!
            .Replace("{mime}", mime).Replace("{base64}", base64);

        var result = _sanitizer.Sanitize(input);

        result.Should().Be(expected);
        _sanitizer.Sanitize(result).Should().Be(result, "長向量也必須冪等");
    }

    private static string ResolveRepoPath(string relativePath)
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        while (directory is not null)
        {
            var candidate = Path.Combine(directory.FullName, relativePath.Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(candidate))
            {
                return candidate;
            }
            directory = directory.Parent;
        }

        throw new FileNotFoundException($"找不到 fixture 引用的素材：{relativePath}");
    }
}
