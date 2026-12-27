import { describe, expect, it } from 'vitest';
import { countScreenshots, plainNoteText, toSnippet } from './dailySummary';
import { notesHtmlToText } from './csv';

describe('清單摘要、搜尋與 CSV 共用日誌文字規則', () => {
  it('連結、粗體和字色不拆開關鍵字，段落和表格仍能分辨', () => {
    const html = '<p>等開<strong>盤</strong>回<span>測</span>後 break<em>out</em>。</p>'
      + '<p><a href="https://example.invalid/" title="a > b">重</a><u>看</u><br>規則 &#x1F4C8;</p>'
      + '<table><tr><td>進場</td><td>出場</td></tr></table>';
    const expected = '等開盤回測後 breakout。 重看 規則 📈 進場 出場';
    expect(toSnippet(html)).toBe(expected);
    expect(plainNoteText(html)).toBe(expected);
    expect(notesHtmlToText(html)).toBe('等開盤回測後 breakout。\n重看\n規則 📈\n進場 出場');
  });

  it('只解碼一次，原始文字中的標籤範例維持可見', () => {
    const html = '<p>甲 &amp;lt; 乙 &lt;img&gt; &quot;&#39;&apos;&#128200;&nbsp;完</p>';
    const expected = "甲 &lt; 乙 <img> \"''📈 完";
    expect(toSnippet(html)).toBe(expected);
    expect(notesHtmlToText(html)).toBe(expected);
    expect(countScreenshots(html)).toBe(0);
  });

  it('引號內的角括號、仿造來源不干擾截圖計數與文字', () => {
    const img = '<img alt="A > B" src="data:image/png;base64,AAAA">';
    const empty = '<img alt="No src=\'data:image/png;base64,AAAA\'">';
    expect(toSnippet('進' + img + '出')).toBe('進 出');
    expect(notesHtmlToText('進' + img + '出')).toBe('進 [image] 出');
    expect(countScreenshots(img)).toBe(1);
    expect(countScreenshots(empty)).toBe(0);
  });
});
