using Chi.TradeLog.Common.Text;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Common;

public class HtmlTextTests
{
    [Fact]
    public void ToSnippet_StripsTags()
    {
        var result = HtmlText.ToSnippet("<p>Hello <b>world</b></p>", 140);

        result.Should().Be("Hello world");
    }

    [Fact]
    public void ToSnippet_CollapsesWhitespace()
    {
        var result = HtmlText.ToSnippet("<p>line one</p>\n\n  <p>line   two</p>", 140);

        result.Should().Be("line one line two");
    }

    [Fact]
    public void ToSnippet_DecodesHtmlEntities()
    {
        var result = HtmlText.ToSnippet("<p>risk &amp; reward &lt;3&gt;</p>", 140);

        result.Should().Be("risk & reward <3>");
    }

    [Fact]
    public void ToSnippet_TruncatesToMaxLength()
    {
        var longText = new string('a', 200);

        var result = HtmlText.ToSnippet($"<p>{longText}</p>", 140);

        result.Should().HaveLength(140);
        result.Should().Be(new string('a', 140));
    }

    [Fact]
    public void ToSnippet_PreservesUnicodeAtCutoff()
    {
        var prefix = new string('文', 139);
        HtmlText.ToSnippet(prefix + "📈收盤", 140).Should().Be(prefix);
        HtmlText.ToSnippet(prefix + "📈收盤", 141).Should().Be(prefix + "📈");
    }

    [Fact]
    public void ToSnippet_ReturnsNull_ForNull()
    {
        HtmlText.ToSnippet(null, 140).Should().BeNull();
    }

    [Fact]
    public void ToSnippet_ReturnsNull_ForEmptyOrWhitespace()
    {
        HtmlText.ToSnippet("", 140).Should().BeNull();
        HtmlText.ToSnippet("   \n  ", 140).Should().BeNull();
    }

    [Fact]
    public void ToSnippet_ReturnsNull_ForImageOnlyNotes()
    {
        // 只含一張截圖（無可見文字）→ null。
        var result = HtmlText.ToSnippet("""<p><img src="data:image/png;base64,AAAA"></p>""", 140);

        result.Should().BeNull();
    }

    /// <summary>
    /// 同一個字詞中加粗、連結或顏色不會產生額外空白，段落與儲存格仍可分辨。
    /// </summary>
    [Fact]
    public void Notes_InlineFormattingDoesNotSplitSearchTerms()
    {
        const string html = """
            <p>等開<strong>盤</strong>回<span>測</span>後 break<em>out</em>。</p>
            <p><a href="https://example.invalid/" title="a > b">重</a><u>看</u><br>規則 &#x1F4C8;</p>
            <table><tr><td>進場</td><td>出場</td></tr></table>
            """;
        const string visible = "等開盤回測後 breakout。 重看 規則 📈 進場 出場";
        HtmlText.ToSnippet(html, 140).Should().Be(visible);
        var prefix = new string('字', 141);
        HtmlText.LongNoteText($"<p>{prefix}</p>{html}").Should().Be(prefix + " " + visible);
    }

    /// <summary>
    /// 屬性中的角括號不會截掉標籤或把圖檔內容送到摘要，替代文字不當作圖檔來源。
    /// </summary>
    [Fact]
    public void Notes_ScreenshotBoundariesIgnoreQuotedText()
    {
        const string image = """<img alt="A > B" src="data:image/png;base64,AAAA">""";
        const string empty = """<img alt="No src='data:image/png;base64,AAAA'">""";
        HtmlText.ToSnippet("進" + image + "出", 140).Should().Be("進 出");
        HtmlText.CountScreenshots(image).Should().Be(1);
        HtmlText.CountScreenshots(empty).Should().Be(0);
        HtmlText.ToSnippet("甲 &amp;lt; 乙", 140).Should().Be("甲 &lt; 乙");
    }

    /// <summary>
    /// 每日與逐筆摘要可搜到圖上標記。保留引號和原文，略過偽裝在其他屬性裡的文字與壞資料。
    /// </summary>
    [Fact]
    public void Notes_SearchesVisibleMarkerTextWithoutImageData()
    {
        const string json = """
            {"version":1,"phase":"entry","pins":[{"x":0,"y":1,"text":"等回測 &lt; <X> 📈"},{"x":1.2,"y":0,"text":"忽略"},{"x":0.5,"y":0.5,"text":"第二根"}]}
            """;
        var encoded = System.Net.WebUtility.HtmlEncode(json);
        var image = $"<img src='data:image/png;base64,AAAA' data-review=\"{encoded}\">";
        const string caption = "等回測 &lt; <X> 📈 第二根";
        HtmlText.ToSnippet($"前{image}後", 140).Should().Be($"前 {caption} 後");
        var prefix = new string('字', 141);
        HtmlText.LongNoteText(prefix + image).Should().Be(prefix + " " + caption);
        HtmlText.ToSnippet($"<img src='data:image/png;base64,AAAA' alt=\"fake data-review='{encoded}'\">", 140).Should().BeNull();
        HtmlText.ToSnippet("<img src='data:image/png;base64,AAAA' data-review='{'>", 140).Should().BeNull();
        HtmlText.ToSnippet($"<img data-review='{encoded}'>", 140).Should().BeNull();
    }
}
