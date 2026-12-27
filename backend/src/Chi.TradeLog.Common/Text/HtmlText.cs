using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Chi.TradeLog.Common.Text;

/// <summary>
/// HTML 文字處理的純函式（無副作用、可單元測試）。
/// </summary>
public static partial class HtmlText
{
    /// <summary>
    /// 逐筆筆記與每日總結清單共用的摘要長度。
    /// </summary>
    private const int SnippetLimit = 140;

    // 僅供已消毒的筆記轉成純文字。跳過完整引號區段，讓 alt、title 內的 > 不會提早結束標籤。
    [GeneratedRegex("""</?([a-z][a-z0-9-]*)\b(?:\sdata-review\s*=\s*(?:"(?<review>[^"]*)"|'(?<review>[^']*)')|[^<>"']|"[^"]*"|'[^']*')*>""",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex TagRegex();

    [GeneratedRegex(@"\s+")]
    private static partial Regex WhitespaceRegex();

    [GeneratedRegex("""<img\b(?:[^<>"']|"[^"]*"|'[^']*')*?\ssrc\s*=\s*["']?data:image/(?:jpeg|png|gif|webp);base64,[a-z0-9+/]""",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex ScreenshotRegex();

    /// <summary>
    /// 計算已消毒筆記中的內嵌截圖數。來源被移除的空白圖片不計入。
    /// </summary>
    public static int CountScreenshots(string? html)
        => string.IsNullOrEmpty(html) ? 0 : ScreenshotRegex().Count(html);

    /// <summary>
    /// 從 HTML 筆記萃取純文字摘要：去除所有標籤、解碼 HTML entity、
    /// 收斂多餘空白後截斷至 <paramref name="maxLength"/> 字。
    /// 輸入為空、或去標籤後無可見文字（例如只含一張截圖）時回傳 <c>null</c>。
    /// </summary>
    /// <param name="html">來源 HTML 筆記（可為 <c>null</c>）。</param>
    /// <param name="maxLength">摘要最大字數（含）。</param>
    /// <returns>純文字摘要；無內容時為 <c>null</c>。</returns>
    public static string? ToSnippet(string? html, int maxLength) => ToSnippet(html, out _, maxLength);

    /// <summary>
    /// 只轉換一次文字，並明確標示摘要是否完整，不以摘要長度猜測。
    /// </summary>
    public static string? ToSnippet(string? html, out bool truncated, int maxLength = SnippetLimit)
    {
        var text = PlainText(html);
        truncated = text is not null && text.Length > maxLength;
        if (text is null || truncated is false)
        {
            return text;
        }

        // 截斷點若在 UTF-16 代理對中間，整個字元留給內文顯示。
        var end = maxLength > 0 && char.IsHighSurrogate(text[maxLength - 1]) ? maxLength - 1 : maxLength;
        return text[..end];
    }

    /// <summary>
    /// 只回傳摘要未涵蓋的長篇筆記全文，短文可直接在清單搜尋。
    /// </summary>
    public static string? LongNoteText(string? html)
    {
        var text = PlainText(html);
        return text is { Length: > SnippetLimit } ? text : null;
    }

    /// <summary>
    /// 截圖在可讀文字中的佔位字。
    /// </summary>
    public const string ScreenshotPlaceholder = "[截圖]";

    [GeneratedRegex(@"[ \t\f\v\u00A0]+")]
    private static partial Regex InlineSpaceRegex();

    [GeneratedRegex(@"\n{3,}")]
    private static partial Regex BlankLinesRegex();

    /// <summary>
    /// 把已消毒的筆記 HTML 轉成給 AI 讀的純文字：保留段落與換行，截圖以 <see cref="ScreenshotPlaceholder"/> 表示
    /// （圖上標記文字接在後面），解碼 entity。沒有內容時回傳空字串。
    /// </summary>
    public static string ToReadableText(string? html)
    {
        if (string.IsNullOrWhiteSpace(html))
        {
            return string.Empty;
        }

        var withoutTags = TagRegex().Replace(html, match =>
        {
            var name = match.Groups[1].Value.ToLowerInvariant();
            var closing = match.Value.StartsWith("</", StringComparison.Ordinal);
            return name switch
            {
                "a" or "b" or "strong" or "i" or "em" or "u" or "s" or "strike" or "sub" or "sup" or "span" or "code" => "",
                "br" => "\n",
                "img" => " " + ScreenshotPlaceholder + (match.Groups["review"].Success ? ReviewText(match).TrimEnd() : string.Empty) + " ",
                "li" => closing ? string.Empty : "\n- ",
                "td" or "th" => " ",
                _ => "\n",
            };
        });
        var decoded = WebUtility.HtmlDecode(withoutTags).Replace("\r\n", "\n").Replace('\r', '\n');
        var lines = decoded.Split('\n').Select(line => InlineSpaceRegex().Replace(line, " ").Trim());
        return BlankLinesRegex().Replace(string.Join("\n", lines), "\n\n").Trim();
    }

    /// <summary>
    /// 把 AI 給的純文字轉成筆記 HTML：空行分段（&lt;p&gt;），段內換行用 &lt;br&gt;，所有文字都先跳脫。
    /// 結果仍會經過筆記消毒器。沒有內容時回傳空字串。
    /// </summary>
    public static string FromPlainText(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return string.Empty;
        }

        var normalized = text.Replace("\r\n", "\n").Replace('\r', '\n').Trim();
        var paragraphs = Regex.Split(normalized, @"\n\s*\n")
            .Select(paragraph => paragraph.Trim())
            .Where(paragraph => paragraph.Length > 0)
            .Select(paragraph => "<p>" + string.Join("<br>", paragraph.Split('\n').Select(line => WebUtility.HtmlEncode(line.Trim()))) + "</p>");
        return string.Concat(paragraphs);
    }

    /// <summary>
    /// 逐筆與每日共用純文字轉換，搜尋與摘要的空白、符號、圖片處理一致。
    /// </summary>
    private static string? PlainText(string? html)
    {
        if (string.IsNullOrWhiteSpace(html))
        {
            return null;
        }

        // 只在段落、表格、換行與截圖之間分詞。行內格式須連回同一個關鍵字。
        var withoutTags = TagRegex().Replace(html, match => match.Groups[1].Value.ToLowerInvariant() switch
        {
            "a" or "b" or "strong" or "i" or "em" or "u" or "s" or "strike" or "sub" or "sup" or "span" or "code" => "",
            "img" when match.Groups["review"].Success => ReviewText(match),
            _ => " ",
        });
        // 解碼 &amp; &lt; &nbsp; 等 HTML entity。
        var decoded = WebUtility.HtmlDecode(withoutTags);
        // 收斂所有連續空白（含換行）為單一空格並修剪首尾。
        var collapsed = WhitespaceRegex().Replace(decoded, " ").Trim();

        return collapsed.Length == 0 ? null : collapsed;
    }

    /// <summary>
    /// 只抽取可在圖片覆盤看見的文字，不把圖片內容、其他屬性或 JSON 放入摘要。
    /// 規則與前端 chartReview.ts 同步。損壞的中繼資料不應妨礙清單與全文搜尋。
    /// </summary>
    private static string ReviewText(Match match)
    {
        var attribute = match.Groups["review"];
        if (attribute.Length > 600_000 || !ScreenshotRegex().IsMatch(match.ValueSpan)) return " ";
        var raw = WebUtility.HtmlDecode(attribute.Value);
        if (raw.Length > 100_000) return " ";
        try
        {
            using var json = JsonDocument.Parse(raw);
            var root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("version", out var version) || version.ValueKind != JsonValueKind.Number || version.GetDouble() != 1 ||
                !root.TryGetProperty("phase", out var phase) || phase.ValueKind != JsonValueKind.String ||
                phase.GetString() is not ("before" or "entry" or "exit" or "after") ||
                !root.TryGetProperty("pins", out var pins) || pins.ValueKind != JsonValueKind.Array) return " ";

            var captions = new List<string>();
            foreach (var pin in pins.EnumerateArray().Take(24))
            {
                if (pin.ValueKind != JsonValueKind.Object || !ValidCoordinate(pin, "x") || !ValidCoordinate(pin, "y") ||
                    !pin.TryGetProperty("text", out var text) || text.ValueKind != JsonValueKind.String) continue;
                var value = text.GetString()!;
                if (value.Length > 500) value = value[..(char.IsHighSurrogate(value[499]) ? 499 : 500)];
                if (!string.IsNullOrWhiteSpace(value)) captions.Add(value);
            }
            // PlainText 最後會統一解碼一次。此處保留使用者原樣輸入的 &lt; 等文字。
            return " " + WebUtility.HtmlEncode(string.Join(" ", captions)) + " ";
        }
        catch (JsonException) { return " "; }
        catch (InvalidOperationException) { return " "; }
    }

    /// <summary>
    /// 圖上標記只接受位於圖片內部的相對座標。
    /// </summary>
    private static bool ValidCoordinate(JsonElement pin, string key)
        => pin.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.Number &&
           value.GetDouble() is >= 0 and <= 1;
}
