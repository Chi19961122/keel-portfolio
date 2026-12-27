// @vitest-environment jsdom
//
// DOMPurify 需要 DOM，而專案的 vitest 預設是 node 環境（見 vitest.config.ts），
// 故本檔以 docblock 單獨切成 jsdom，不影響其餘純函式測試的環境。
//
// 這裡的向量與 `docs/sanitizer-vectors.json` 同源；後端的 C# 消毒器要跑同一份輸入，
// 任一邊要改，兩邊同一個 commit 一起改。
import { describe, expect, it } from 'vitest';
import { sanitizeNotes } from './sanitizeNotes';

const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';

describe('sanitizeNotes：既有內容不得被洗掉', () => {
  it('保留既有截圖的 data:image/jpeg，但剝掉 style 屬性', () => {
    // 這是最重要的一條：全站既有日記截圖都是這個形狀（styleImages() 寫的 inline style）。
    // src 不見＝使用者的截圖消失；style 被剝是刻意的，版面改由 CSS Modules 負責。
    expect(
      sanitizeNotes(`<img src="${JPEG}" style="max-width:100%;border-radius:8px;display:block;margin:10px 0">`),
    ).toBe(`<img src="${JPEG}">`);
  });

  it('保留 img 的尺寸與替代文字屬性', () => {
    expect(sanitizeNotes(`<img src="${JPEG}" width="300" height="200" alt="chart">`)).toBe(
      `<img src="${JPEG}" width="300" height="200" alt="chart">`,
    );
  });

  it('保留 toolbar 產生的粗體／斜體／底線', () => {
    expect(sanitizeNotes('<b>bold</b><i>it</i><u>u</u>')).toBe('<b>bold</b><i>it</i><u>u</u>');
  });

  it('保留 contentEditable 打字產生的 div／br', () => {
    expect(sanitizeNotes('<div>a<br>b</div>')).toBe('<div>a<br>b</div>');
  });

  it('保留貼上富文字帶進來的清單、標題、分隔線、引用', () => {
    expect(sanitizeNotes('<ul><li>a</li></ul>')).toBe('<ul><li>a</li></ul>');
    expect(sanitizeNotes('<h2>t</h2><hr><blockquote>q</blockquote>')).toBe('<h2>t</h2><hr><blockquote>q</blockquote>');
  });

  it('保留表格的 caption 與 colspan／align（覆寫 ALLOWED_URI_REGEXP 會靜默吃掉這些）', () => {
    const table = '<table><caption>c</caption><tbody><tr><td colspan="2" align="left">x</td></tr></tbody></table>';
    expect(sanitizeNotes(table)).toBe(table);
  });
});

describe('sanitizeNotes：攻擊向量', () => {
  it('拔掉 data:image/svg+xml 的 src（SVG 可夾腳本，放行等於白名單破功）', () => {
    expect(sanitizeNotes('<img src="data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+">')).toBe(
      '<img>',
    );
  });

  it('拔掉偽裝成圖片的 data:text/html', () => {
    expect(sanitizeNotes('<img src="data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==">')).toBe('<img>');
  });

  it('大小寫／前置空白繞過無效', () => {
    expect(sanitizeNotes('<img src="  DaTa:image/SVG+xml;base64,PHN2Zz4=">')).toBe('<img>');
  });

  it('拔掉遠端 img（tracking pixel；編輯器本身只產生 data:）', () => {
    expect(sanitizeNotes('<img src="https://evil.example/px.gif">')).toBe('<img>');
  });

  it('移除 on* 事件屬性', () => {
    expect(sanitizeNotes('<img src="x" onerror="alert(1)">')).toBe('<img>');
  });

  it('移除 script 標籤且不保留其內容', () => {
    expect(sanitizeNotes('<script>alert(1)</script>')).toBe('');
  });

  it('移除 style 元素且不保留其內容', () => {
    expect(sanitizeNotes('<style>body{display:none}</style>')).toBe('');
  });

  it('移除 iframe', () => {
    expect(sanitizeNotes('<iframe src="https://evil"></iframe>')).toBe('');
  });

  it('移除 javascript: 連結但保留文字', () => {
    expect(sanitizeNotes('<a href="javascript:alert(1)">x</a>')).toBe('<a>x</a>');
  });

  it('剝掉 span 的 style（含 url() 資料外送寫法）但保留文字', () => {
    expect(sanitizeNotes('<span style="background:url(https://evil/x)">t</span>')).toBe('<span>t</span>');
  });

  it('擋住 mXSS（parser 差異繞過）', () => {
    expect(sanitizeNotes('<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>')).toBe('');
  });
});

describe('sanitizeNotes：外連處理', () => {
  it('外連強制補上 rel="noopener noreferrer"', () => {
    expect(sanitizeNotes('<a href="https://example.com" target="_blank">link</a>')).toBe(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">link</a>',
    );
  });

  it('來源自帶的 rel 被丟棄（hook 在屬性過濾之後才寫入）', () => {
    expect(sanitizeNotes('<a href="https://example.com" rel="evil">x</a>')).toBe(
      '<a href="https://example.com">x</a>',
    );
  });
});

describe('sanitizeNotes：冪等與邊界', () => {
  const VECTORS = [
    `<img src="${JPEG}" style="max-width:100%">`,
    '<img src="data:image/svg+xml;base64,PHN2Zz4=">',
    '<img src="x" onerror="alert(1)">',
    '<script>alert(1)</script>',
    '<a href="javascript:alert(1)">x</a>',
    '<b>bold</b><i>it</i><u>u</u>',
    '<div>a<br>b</div>',
    '<style>body{display:none}</style>',
    '<span style="background:url(https://evil/x)">t</span>',
    '<ul><li>a</li></ul>',
    '<img src="https://evil.example/px.gif">',
    '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
    '<a href="https://example.com" target="_blank">link</a>',
    '<table><caption>c</caption><tbody><tr><td colspan="2" align="left">x</td></tr></tbody></table>',
    '<iframe src="https://evil"></iframe>',
    '<h2>t</h2><hr><blockquote>q</blockquote>',
  ];

  it.each(VECTORS)('冪等：sanitize(sanitize(x)) === sanitize(x) — %s', (input) => {
    // 不冪等的話，日記會在每次「開啟→編輯→存檔」的往返中慢慢腐爛，
    // 而且腐爛得非常慢、沒人查得出來。這比 XSS 更難發現。
    const once = sanitizeNotes(input);
    expect(sanitizeNotes(once)).toBe(once);
  });

  it('null / undefined / 空字串一律回空字串', () => {
    expect(sanitizeNotes(null)).toBe('');
    expect(sanitizeNotes(undefined)).toBe('');
    expect(sanitizeNotes('')).toBe('');
  });

  it('長 base64 逐字元不變（真實截圖是數十萬字元，短字串測不出序列化問題）', () => {
    const long = `data:image/jpeg;base64,${'/9j/4AAQSkZJRgABAQAAAQABAAD'.repeat(15000)}`;
    const out = sanitizeNotes(`<img src="${long}" style="max-width:100%">`);
    expect(out).toBe(`<img src="${long}">`);
    expect(sanitizeNotes(out)).toBe(out);
  });
});
