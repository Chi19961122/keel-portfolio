import { describe, it, expect } from 'vitest';
import { countScreenshots, dailySummaryContentKey, toSnippet } from './dailySummary';

describe('dailySummaryContentKey', () => {
  it('內容相同就指紋相同（重新開啟不該被當成使用者編輯）', () => {
    expect(dailySummaryContentKey(null, '')).toBe(dailySummaryContentKey(null, ''));
    expect(dailySummaryContentKey('Calm', '<p>x</p>')).toBe(dailySummaryContentKey('Calm', '<p>x</p>'));
  });

  it('mood 或 notes 任一變更都算變更', () => {
    expect(dailySummaryContentKey('Calm', '')).not.toBe(dailySummaryContentKey(null, ''));
    expect(dailySummaryContentKey(null, 'a')).not.toBe(dailySummaryContentKey(null, 'b'));
  });

  it('清空既有內容算變更（刻意清空必須寫得回去）', () => {
    expect(dailySummaryContentKey(null, '')).not.toBe(dailySummaryContentKey('Calm', '<p>x</p>'));
  });
});

describe('countScreenshots', () => {
  it('只計算含內嵌圖檔來源的 img，忽略被移除的來源、外部圖與文字', () => {
    const html = '<img alt="交易" src="data:image/jpeg;base64,AAAA"><IMG SRC=\'data:image/png;base64,BBBB\'>'
      + '<img><img src="https://example.invalid"><img data-src="data:image/png;base64,CCCC">'
      + '&lt;img src="data:image/jpeg;base64,DDDD"&gt;';
    expect(countScreenshots(html)).toBe(2);
    expect(countScreenshots(null)).toBe(0);
  });
});

describe('toSnippet', () => {
  it('摘要最多 140 個 UTF-16 單位，截斷不拆開表情符號', () => {
    const prefix = '文'.repeat(139);
    expect(toSnippet(prefix + '📈收盤')).toBe(prefix);
    expect(toSnippet(prefix.slice(1) + '📈收盤')).toBe(prefix.slice(1) + '📈');
  });

  it('null / undefined / 空字串回傳 null', () => {
    expect(toSnippet(null)).toBeNull();
    expect(toSnippet(undefined)).toBeNull();
    expect(toSnippet('')).toBeNull();
  });

  it('去除 HTML 標籤並壓縮空白', () => {
    expect(toSnippet('<p>Hello <b>world</b></p>')).toBe('Hello world');
    expect(toSnippet('line1<br>line2')).toBe('line1 line2');
  });

  it('解碼常見 HTML entity', () => {
    expect(toSnippet('a &amp; b &lt;c&gt;')).toBe('a & b <c>');
    expect(toSnippet('x&nbsp;y')).toBe('x y');
  });

  it('純標籤（無可見文字）回傳 null', () => {
    expect(toSnippet('<img src="data:...">')).toBeNull();
    expect(toSnippet('<div></div>')).toBeNull();
  });

  it('超過 140 字截斷', () => {
    const long = 'a'.repeat(200);
    expect(toSnippet(long)).toHaveLength(140);
  });

  it('剛好 140 字不截斷', () => {
    const exact = 'b'.repeat(140);
    expect(toSnippet(exact)).toHaveLength(140);
  });
});
