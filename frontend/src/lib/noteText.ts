import { readReview } from './chartReview';

/** 限已消毒的日誌文字，標籤與行內格式清單和後端 Common/Text/HtmlText.cs 一致。 */
const TAG = /<\/?([a-z][a-z0-9-]*)\b(?:\sdata-review\s*=\s*(?:"([^"]*)"|'([^']*)')|[^<>"']|"[^"]*"|'[^']*')*>/gi;
const INLINE = new Set(['a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'sub', 'sup', 'span', 'code']);
const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

/** 一次解碼，避免二次替換把純文字範例 &amp;lt; 誤作小於符號。 */
function decode(html: string) {
  return html.replace(/&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#[xX][\da-fA-F]{1,6});/g, (raw, key: string) => {
    if (!key.startsWith('#')) return ENTITIES[key];
    const n = /^#x/i.test(key) ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : raw;
  });
}

/** 行內樣式連回原詞，摘要分隔段落，CSV 保留換行與截圖位置。 */
export function readNoteText(html: string | null | undefined, mode: 'search' | 'csv'): string {
  if (!html) return '';
  const visible = html.replace(TAG, (markup: string, name: string, double?: string, single?: string) => {
    const tag = name.toLowerCase();
    if (INLINE.has(tag)) return '';
    const attribute = double ?? single;
    if (tag === 'img' && attribute && attribute.length <= 600000 && countScreenshots(markup)) {
      const { pins } = readReview(decode(attribute), 0);
      // 標記文字來自 JSON，外層再解碼時不可把手打的 &lt; 當成 HTML。
      const captions = pins.map(pin => pin.text.trim()).filter(Boolean).join(mode === 'csv' ? ' · ' : ' ');
      return ' ' + (mode === 'csv' ? '[image] ' : '') + captions.replaceAll('&', '&amp;') + ' ';
    }
    if (mode === 'search' || tag === 'td' || tag === 'th') return ' ';
    return tag === 'img' ? ' [image] ' : '\n';
  });
  const text = decode(visible);
  if (mode === 'search') return text.replace(/\s+/g, ' ').trim();
  return text.split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/** 只計入真實 src 屬性中的內嵌圖片，略過其他引號內的文字。 */
export function countScreenshots(html: string | null | undefined): number {
  const images = html?.match(/<img\b(?:[^<>"']|"[^"]*"|'[^']*')*?\ssrc\s*=\s*["']?data:image\/(?:jpeg|png|gif|webp);base64,[a-z0-9+/]/gi);
  return images?.length ?? 0;
}
