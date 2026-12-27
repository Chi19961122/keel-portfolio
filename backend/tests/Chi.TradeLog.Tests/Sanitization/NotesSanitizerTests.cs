using Chi.TradeLog.Services.Sanitization;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Sanitization;

/// <summary>
/// notes 消毒器測試。向量與 golden 輸出對齊前端 DOMPurify 的實跑結果
/// （權威清單見 <c>docs/ENGINEERING_SYSTEM.md</c>）。
/// </summary>
public class NotesSanitizerTests
{
    private readonly NotesSanitizer _sanitizer = new();

    /// <summary>
    /// 既有截圖必須原樣存活（僅剝掉 style 屬性）——這是整份規格最重要的回歸點：
    /// 白名單若擋掉 data: 圖片，全站既有日記截圖會一次消失。
    /// </summary>
    [Fact]
    public void Sanitize_KeepsInlineScreenshot_AndStripsStyle()
    {
        const string input =
            "<img src=\"data:image/jpeg;base64,/9j/4AAQ\" " +
            "style=\"max-width:100%;border-radius:8px;display:block;margin:10px 0\">";

        _sanitizer.Sanitize(input).Should().Be("<img src=\"data:image/jpeg;base64,/9j/4AAQ\">");
    }

    /// <summary>
    /// 整份規格最要緊的一條：放行 data: 卻不排除 SVG 等於白名單破功
    /// （SVG 內可夾 script 與事件屬性）。不合規時拔 src、保留空殼。
    /// </summary>
    [Theory]
    [InlineData("<img src=\"data:image/svg+xml;base64,PHN2Zz4=\">")]
    [InlineData("<img src=\"data:text/html;base64,PHNjcmlwdD4=\">")]
    [InlineData("<img src=\"  DaTa:image/SVG+xml;base64,PHN2Zz4=\">")]
    [InlineData("<img src=\"https://evil.example/px.gif\">")]
    [InlineData("<img src=\"x\" onerror=\"alert(1)\">")]
    public void Sanitize_StripsSrc_ForDisallowedImageSources(string input)
    {
        _sanitizer.Sanitize(input).Should().Be("<img>");
    }

    [Theory]
    [InlineData("<script>alert(1)</script>")]
    [InlineData("<style>body{display:none}</style>")]
    [InlineData("<iframe src=\"https://evil\"></iframe>")]
    [InlineData("<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>")]
    public void Sanitize_RemovesDangerousConstructs(string input)
    {
        _sanitizer.Sanitize(input).Should().BeEmpty();
    }

    [Fact]
    public void Sanitize_DropsJavascriptHref_ButKeepsText()
    {
        _sanitizer.Sanitize("<a href=\"javascript:alert(1)\">x</a>").Should().Be("<a>x</a>");
    }

    [Fact]
    public void Sanitize_ForcesRel_OnTargetedLinks()
    {
        _sanitizer.Sanitize("<a href=\"https://example.com\" target=\"_blank\">link</a>")
            .Should().Be("<a href=\"https://example.com\" target=\"_blank\" rel=\"noopener noreferrer\">link</a>");
    }

    /// <summary>
    /// 攻擊者自帶的 rel 不得留存（必須由消毒器覆寫，否則可寫成空字串繞過）。
    /// </summary>
    [Fact]
    public void Sanitize_OverwritesAttackerSuppliedRel()
    {
        _sanitizer.Sanitize("<a href=\"https://example.com\" target=\"_blank\" rel=\"\">l</a>")
            .Should().Contain("rel=\"noopener noreferrer\"");
    }

    /// <summary>
    /// 非 URI 屬性必須存活。前端曾因覆寫全域 URI 正則而把 colspan／align／target
    /// 整批當成非法 URI 刪掉——那是資料損毀而非防護失效，特別容易漏測。
    /// </summary>
    [Theory]
    [InlineData("<b>bold</b><i>it</i><u>u</u>")]
    [InlineData("<div>a<br>b</div>")]
    [InlineData("<ul><li>a</li></ul>")]
    [InlineData("<h2>t</h2><hr><blockquote>q</blockquote>")]
    [InlineData("<table><caption>c</caption><tbody><tr><td colspan=\"2\" align=\"left\">x</td></tr></tbody></table>")]
    [InlineData("<img src=\"data:image/jpeg;base64,AAAA\" width=\"300\" height=\"200\" alt=\"chart\">")]
    public void Sanitize_PreservesLegitimateContent(string input)
    {
        _sanitizer.Sanitize(input).Should().Be(input);
    }

    /// <summary>
    /// 不在白名單、但內容無害的容器標籤必須「拆標籤、留內容」。
    /// 從現代網站貼上的內容幾乎都包在 <c>article</c>／<c>section</c> 這類容器裡，
    /// 整包丟棄等於吃掉使用者貼進來的東西——這正是不能用「移除標籤即移除子樹」的原因。
    /// </summary>
    [Theory]
    [InlineData("<article><p>text</p></article>", "<p>text</p>")]
    [InlineData("<section><b>t</b></section>", "<b>t</b>")]
    [InlineData("<form>hello</form>", "hello")]
    [InlineData("<font color=\"red\">t</font>", "t")]
    public void Sanitize_UnwrapsBenignContainers_KeepingContent(string input, string expected)
    {
        _sanitizer.Sanitize(input).Should().Be(expected);
    }

    /// <summary>
    /// 這幾條的結果**由 HTML parser 決定、不是白名單決定**，兩邊各自實跑確認一致
    /// （前端 DOMPurify 的輸出由 fe-core 實測提供）。
    /// <para>
    /// `head`／`svg` 裡的 `p` 之所以活著，是因為 parser 在消毒器走訪之前就把它搬成兄弟節點了
    /// （`p` 會中斷 svg 的 foreign content、`head` 裡的 `p` 被推進 `body`），
    /// 輪不到 <see cref="NotesSanitizer"/> 的「連內容一起丟」清單處理。
    /// **看清單會以為這些內容會被丟掉，只有實跑才知道不會**——所以這幾條要釘住，
    /// 免得日後有人「照清單修正」反而把兩邊改成不一致。
    /// </para>
    /// </summary>
    [Theory]
    [InlineData("<head><p>h</p></head>", "<p>h</p>")]
    [InlineData("<svg><p>s</p></svg>", "<p>s</p>")]
    [InlineData("<video><p>v</p></video>", "")]
    [InlineData("<template><p>t</p></template>", "")]
    [InlineData("<title>x</title>", "")]
    // selectedcontent 是 DOMPurify 3.x 新增的 DoS 緩解項；不在白名單故必被移除，
    // 兩邊都必須「連內容一起丟」才不會分歧。
    [InlineData("<selectedcontent><p>x</p></selectedcontent>", "")]
    public void Sanitize_MatchesFrontend_OnParserDependentVectors(string input, string expected)
    {
        _sanitizer.Sanitize(input).Should().Be(expected);
    }

    /// <summary>
    /// **已知且刻意接受的前後端差異**：`&lt;noscript&gt;` 內的**所有內容**（純文字、inline、
    /// 區塊級標記一律涵蓋，不限區塊級），後端連內容一起丟、前端 DOMPurify 全部保留。
    /// <para>
    /// 根因是兩邊 parser 對 noscript 的 scripting flag 不同：前端 DOMPurify 走
    /// <c>DOMParser</c>（inert document、scripting **disabled**），子節點被當標記解析並搬成
    /// 兄弟節點，消毒器看到 noscript 時它已經是空的、無子樹可丟；AngleSharp 是 scripting
    /// **enabled**，子節點是**單一原始文字節點**。
    /// </para>
    /// <para>
    /// <b>為什麼不把 noscript 從清單拿掉來對齊</b>（已實測，不是推測）：拿掉後這邊會變成
    /// 輸出**跳脫過的文字**——`&lt;noscript&gt;&lt;p&gt;n&lt;/p&gt;&lt;/noscript&gt;` 得到
    /// <c>&amp;lt;p&amp;gt;n&amp;lt;/p&amp;gt;</c>，連 `&lt;script&gt;` 也變成畫面上可見的跳脫字串
    /// （雖然 inert）。那是**更難看的新分歧**，比現狀差。兩邊都只能靠字串預處理硬收，
    /// 代價大於效益。
    /// </para>
    /// <para>
    /// 安全上可接受：差異方向是「後端較嚴」，且前端保留 noscript 內容時，內層仍逐一過白名單
    /// （其 `&lt;script&gt;` 仍為空、遠端 img 仍被拔 src），並未連帶保留任何危險物。
    /// </para>
    /// </summary>
    [Theory]
    [InlineData("<noscript>plain text</noscript>")]
    [InlineData("<noscript><b>bold</b></noscript>")]
    [InlineData("<noscript><p>n</p></noscript>")]
    [InlineData("<noscript><div>d</div></noscript>")]
    [InlineData("<noscript><script>alert(1)</script></noscript>")]
    [InlineData("<noscript></noscript>")]
    public void Sanitize_DropsAllNoscriptContent_KnownAcceptedDivergence(string input)
    {
        _sanitizer.Sanitize(input).Should().BeEmpty();
    }

    /// <summary>
    /// 上面那條差異之所以可接受的關鍵前提：正常 UI 路徑的內容已先經前端消毒，
    /// 前端的產物進到後端必須穩定（`fe(be(x))` 收斂）。這條若紅了，差異就不再可接受。
    /// </summary>
    [Fact]
    public void Sanitize_IsStable_OnFrontendSanitizedNoscriptOutput()
    {
        _sanitizer.Sanitize("<p>n</p>").Should().Be("<p>n</p>");
        _sanitizer.Sanitize("plain text").Should().Be("plain text");
        _sanitizer.Sanitize("<b>bold</b>").Should().Be("<b>bold</b>");
    }

    [Fact]
    public void Sanitize_RemovesStyleAttribute_ButKeepsElementAndText()
    {
        _sanitizer.Sanitize("<span style=\"background:url(https://evil/x)\">t</span>")
            .Should().Be("<span>t</span>");
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("   ")]
    public void Sanitize_ReturnsEmpty_ForBlankInput(string? input)
    {
        _sanitizer.Sanitize(input).Should().BeEmpty();
    }

    /// <summary>
    /// 冪等性：資料會走「前端消毒 → 存 → 後端消毒 → 讀回 → 前端消毒」的循環，
    /// 任一邊不冪等，日記就會在每次開關之間慢慢腐爛，而且腐爛得很慢、沒人查得出來。
    /// </summary>
    [Theory]
    [InlineData("<img src=\"data:image/jpeg;base64,/9j/4AAQ\" style=\"max-width:100%\">")]
    [InlineData("<a href=\"https://example.com\" target=\"_blank\">link</a>")]
    [InlineData("<table><caption>c</caption><tbody><tr><td colspan=\"2\">x</td></tr></tbody></table>")]
    [InlineData("<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>")]
    [InlineData("<div>a<br>b</div><span style=\"color:red\">t</span>")]
    public void Sanitize_IsIdempotent(string input)
    {
        var once = _sanitizer.Sanitize(input);
        _sanitizer.Sanitize(once).Should().Be(once);
    }

    /// <summary>
    /// 真實截圖長度的 round-trip：實際 data URI 有數十萬字元，短假字串測不出
    /// 屬性序列化與編碼轉換的問題（截圖遺失正是使用者看得到的災難）。
    /// </summary>
    [Fact]
    public void Sanitize_PreservesLongRealisticBase64_Verbatim()
    {
        // 以 base64 字母表產生 400,000 字元，涵蓋 + / = 等易出錯字元。
        const string alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        var payload = string.Create(400_000, alphabet, (span, alpha) =>
        {
            for (var i = 0; i < span.Length; i++)
            {
                span[i] = alpha[i % alpha.Length];
            }
        });
        var input = $"<img src=\"data:image/jpeg;base64,{payload}\">";

        var result = _sanitizer.Sanitize(input);

        result.Should().Be(input);
        _sanitizer.Sanitize(result).Should().Be(result);
    }
}
