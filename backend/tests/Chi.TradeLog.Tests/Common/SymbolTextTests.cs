using Chi.TradeLog.Common.Text;
using FluentAssertions;
using Xunit;

namespace Chi.TradeLog.Tests.Common;

/// <summary>
/// <see cref="SymbolText.NormalizeCandidates"/> 的鏡射測試表——與前端
/// <c>frontend/src/lib/instruments.test.ts</c> 的 <c>normalizeSymbolCandidates</c> 測試表
/// 內容相同（同樣的輸入、同樣的期望輸出），驗證前後端代號正規化不會分歧。
/// </summary>
public class SymbolTextTests
{
    /// <summary>
    /// 已知商品規格代號（模擬 instruments 規格表），用來判斷候選清單裡「哪一個候選會真的命中」。
    /// </summary>
    private static readonly HashSet<string> KnownInstruments = ["MNQ", "MES", "MGC", "M6E", "6E", "CL"];

    private static string? FirstMatch(string raw) =>
        SymbolText.NormalizeCandidates(raw).FirstOrDefault(KnownInstruments.Contains);

    [Theory]
    [InlineData("MNQ", "MNQ")]
    [InlineData("MNQU6", "MNQ")]
    [InlineData("MNQ 09-26", "MNQ")]
    [InlineData("/MNQ", "MNQ")]
    [InlineData("/MNQU6", "MNQ")]
    [InlineData("M6E", "M6E")]
    [InlineData("6E", "6E")]
    [InlineData("CL", "CL")]
    [InlineData("MESZ25", "MES")]
    [InlineData("MGCQ6", "MGC")]
    [InlineData("AAPL", null)]
    [InlineData("MNQX", null)]
    public void NormalizeCandidates_FirstMatchAgainstKnownInstruments(string raw, string? expected)
    {
        FirstMatch(raw).Should().Be(expected);
    }

    [Fact]
    public void NormalizeCandidates_PutsOriginalUppercasedFormFirst()
    {
        SymbolText.NormalizeCandidates("mnq").Should().StartWith("MNQ");
    }

    [Fact]
    public void NormalizeCandidates_DoesNotStripMonthLetterWithoutTrailingDigits()
    {
        // MNQ 結尾的 Q 是月份字母，但後面沒有數字，不該被當成月份碼剝掉。
        SymbolText.NormalizeCandidates("MNQ").Should().NotContain("MN");
    }

    [Fact]
    public void NormalizeCandidates_DoesNotMangleTypo_MNQX()
    {
        // MNQX 是打錯字（X 是月份字母但後面沒數字），不應該被救成 MNQ。
        SymbolText.NormalizeCandidates("MNQX").Should().NotContain("MNQ");
    }
}
