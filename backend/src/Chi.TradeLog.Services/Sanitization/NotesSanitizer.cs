using System.Text.RegularExpressions;
using Ganss.Xss;

namespace Chi.TradeLog.Services.Sanitization;

/// <summary>
/// 以 <c>HtmlSanitizer</c>（Ganss.Xss，底層 AngleSharp）實作的 notes 消毒器。
/// <para>
/// 白名單的權威定義在 <c>docs/ENGINEERING_SYSTEM.md</c>；前端 <c>DOMPurify</c> 設定必須與此
/// 保持一致，**任一邊要改就同一個 commit 兩邊一起改**（比照該檔前後端計算鏡射的規矩）。
/// 兩邊不一致會造成使用者內容靜默損毀，而不只是防護落差。
/// </para>
/// <para>
/// <b>為什麼不自己寫</b>：手刻 HTML 消毒器是這類漏洞的經典來源（解析器差異、mXSS、
/// 屬性跳脫），一律交給久經審計的函式庫，本類別只負責「設定政策」與「補上函式庫沒做的 per-tag 規則」。
/// </para>
/// </summary>
public class NotesSanitizer : INotesSanitizer
{
    /// <summary>
    /// 允許的標籤。除了編輯器自身會產生的排版標籤外，也涵蓋使用者「貼上富文字」會帶進來的
    /// 清單／標題／表格——貼上路徑未被攔截，白名單開太緊會靜默洗掉既有真實內容。
    /// </summary>
    private static readonly string[] AllowedTags =
    [
        "b", "strong", "i", "em", "u", "s", "strike", "sub", "sup", "br", "p", "div", "span",
        "ul", "ol", "li", "blockquote", "pre", "code", "hr",
        "h1", "h2", "h3", "h4", "h5", "h6",
        "table", "caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "th", "td",
        "a", "img",
    ];

    /// <summary>
    /// 允許的屬性。
    /// <para>
    /// <c>style</c> 刻意不在此：嚴格 CSP 下 style 屬性本來就不會生效，留著只會多養一塊
    /// CSS 注入面卻換不到任何呈現好處（圖片版面改由 CSS Modules 規則負責）。
    /// </para>
    /// <para>
    /// <c>rel</c> 也刻意不在此：放行等於讓來源自己決定（可寫成空字串），改由消毒後強制覆寫。
    /// </para>
    /// </summary>
    private static readonly string[] AllowedAttributes =
    [
        "data-review", "src", "alt", "width", "height", "href", "title", "target",
        "colspan", "rowspan", "align", "class",
    ];

    /// <summary>
    /// <c>img</c> 的 <c>src</c> 唯一允許的形式：canvas 壓縮後的 base64 圖片 data URI。
    /// <para>
    /// <b>刻意大小寫敏感、且不先 trim</b>：<c>canvas.toDataURL()</c> 固定產出小寫前綴，
    /// 嚴格比對才是 fail-closed；放寬會讓 <c>"  DaTa:image/SVG+xml;..."</c> 這類變形繞過。
    /// </para>
    /// <para>
    /// <b>不含 svg+xml 是本規格最要緊的一條</b>：SVG 內可夾 <c>&lt;script&gt;</c> 與事件屬性，
    /// 放行 <c>data:</c> 卻不排除 SVG 等於整條白名單破功。
    /// </para>
    /// </summary>
    private static readonly Regex AllowedImageSrc = new(
        @"^data:image/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/=\s]*$",
        RegexOptions.Compiled | RegexOptions.CultureInvariant);

    /// <summary>
    /// <c>a</c> 的 <c>href</c> 允許的 scheme（小寫比對）。
    /// </summary>
    private static readonly string[] AllowedLinkSchemes = ["http:", "https:", "mailto:"];

    /// <summary>
    /// 移除時**連同內容一併丟棄**的標籤（對齊前端 DOMPurify 的 <c>FORBID_CONTENTS</c> 預設值）。
    /// <para>
    /// 其餘不在白名單的標籤採「拆掉標籤、保留文字」——貼上的內容常被包在
    /// <c>&lt;article&gt;</c>／<c>&lt;section&gt;</c> 這類容器裡，整包丟棄等於吃掉使用者內容。
    /// 但這幾個標籤的內容是原始文字（腳本、樣式、MathML），保留下來只會變成垃圾或成為
    /// mXSS 的材料，必須連內容一起移除。
    /// </para>
    /// <para>
    /// 兩邊語意若不一致，同一份 notes 在前後端會得到不同結果，往返之間內容會持續漂移。
    /// </para>
    /// </summary>
    private static readonly HashSet<string> DropWithContentTags = new(StringComparer.OrdinalIgnoreCase)
    {
        "annotation-xml", "audio", "desc", "foreignobject", "head", "iframe", "math",
        "mi", "mn", "mo", "ms", "mtext", "noembed", "noframes", "noscript", "plaintext",
        "script", "selectedcontent", "style", "svg", "template", "title", "video", "xmp",
    };

    private readonly HtmlSanitizer _sanitizer;

    /// <summary>
    /// 建立消毒器並套用白名單政策。
    /// </summary>
    public NotesSanitizer()
    {
        _sanitizer = new HtmlSanitizer();

        _sanitizer.AllowedTags.Clear();
        foreach (var tag in AllowedTags)
        {
            _sanitizer.AllowedTags.Add(tag);
        }

        _sanitizer.AllowedAttributes.Clear();
        foreach (var attribute in AllowedAttributes)
        {
            _sanitizer.AllowedAttributes.Add(attribute);
        }

        // 泛用 scheme 檢查放寬到含 data:，讓 img 的截圖 data URI 能存活到 PostProcessNode；
        // 真正的嚴格政策（哪個標籤能用哪種 URI）一律在 PostProcessNode 裡執行。
        // 註：函式庫預設只有 http/https，不加 data: 的話所有內嵌截圖會被整批剝掉。
        _sanitizer.AllowedSchemes.Clear();
        _sanitizer.AllowedSchemes.Add("http");
        _sanitizer.AllowedSchemes.Add("https");
        _sanitizer.AllowedSchemes.Add("mailto");
        _sanitizer.AllowedSchemes.Add("data");

        _sanitizer.AllowDataAttributes = false;

        // 移除不允許的標籤時保留其文字內容（對齊前端 DOMPurify 的 KEEP_CONTENT）。
        // DropWithContentTags 是這條規則的例外，於 RemovingTag 事件中先清空內容再讓函式庫移除。
        _sanitizer.KeepChildNodes = true;

        _sanitizer.RemovingTag += OnRemovingTag;
        _sanitizer.PostProcessNode += OnPostProcessNode;
    }

    /// <summary>
    /// 依白名單消毒 notes HTML；<c>null</c>／空白一律回空字串。
    /// </summary>
    public string Sanitize(string? html)
    {
        return string.IsNullOrWhiteSpace(html) ? string.Empty : _sanitizer.Sanitize(html);
    }

    /// <summary>
    /// 標籤被移除前先行處理：屬於 <see cref="DropWithContentTags"/> 者先清空子節點，
    /// 使其內容不會因 <c>KeepChildNodes</c> 而被拉到上層保留。
    /// </summary>
    private static void OnRemovingTag(object? sender, RemovingTagEventArgs e)
    {
        if (DropWithContentTags.Contains(e.Tag.NodeName))
        {
            e.Tag.InnerHtml = string.Empty;
        }
    }

    /// <summary>
    /// 消毒完成後對每個節點執行函式庫泛用規則涵蓋不到的 per-tag 政策。
    /// <para>
    /// 這裡是 <c>img</c> 只准 data 圖片、<c>a</c> 只准 http(s)/mailto 並強制補 <c>rel</c> 的地方；
    /// 泛用的 scheme 允許清單不分標籤，無法表達「a 可以 https、img 不行」這種規則。
    /// </para>
    /// </summary>
    private static void OnPostProcessNode(object? sender, PostProcessNodeEventArgs e)
    {
        if (e.Node is not AngleSharp.Dom.IElement element)
        {
            return;
        }

        ApplyPolicy(element);
        foreach (var descendant in element.QuerySelectorAll("*"))
        {
            ApplyPolicy(descendant);
        }
    }

    /// <summary>
    /// 對單一元素套用 per-tag 的 URI 與連結政策。
    /// </summary>
    private static void ApplyPolicy(AngleSharp.Dom.IElement element)
    {
        var name = element.NodeName;
        if (name != "IMG") element.RemoveAttribute("data-review");

        if (string.Equals(name, "IMG", StringComparison.Ordinal))
        {
            // 不合規時只拔掉 src、保留空的 <img> 節點（對齊前端 DOMPurify 的行為，
            // 兩邊若一個拔屬性一個拔節點，往返比對會分歧）。
            var src = element.GetAttribute("src");
            if (src is null || AllowedImageSrc.IsMatch(src) is false)
            {
                element.RemoveAttribute("src");
                element.RemoveAttribute("data-review");
            }
            return;
        }

        if (string.Equals(name, "A", StringComparison.Ordinal))
        {
            var href = element.GetAttribute("href");
            if (href is not null && IsAllowedLink(href) is false)
            {
                element.RemoveAttribute("href");
            }

            // 連結若在新分頁開啟，一律補上 rel 防 tabnabbing；不放行來源自帶的 rel。
            if (element.HasAttribute("target"))
            {
                element.SetAttribute("rel", "noopener noreferrer");
            }
            return;
        }

        // 其餘標籤不得挾帶任何 URI 屬性中的 data:（例如殘留的 background/src）。
        foreach (var attribute in element.Attributes.ToArray())
        {
            if (attribute.Value.TrimStart().StartsWith("data:", StringComparison.OrdinalIgnoreCase))
            {
                element.RemoveAttribute(attribute.Name);
            }
        }
    }

    /// <summary>
    /// 判斷連結是否為允許的 scheme（忽略前導空白與大小寫）。
    /// </summary>
    private static bool IsAllowedLink(string href)
    {
        var trimmed = href.TrimStart();
        return AllowedLinkSchemes.Any(scheme =>
                   trimmed.StartsWith(scheme, StringComparison.OrdinalIgnoreCase))
               || trimmed.StartsWith('#')
               || trimmed.StartsWith('/');
    }
}
