import { readNoteText } from './noteText';
export { countScreenshots } from './noteText';

/** 每日總結完整內容（per-user per-date）。 */
export interface DailySummary {
  /** 總結日期（ISO <c>yyyy-MM-dd</c>）。 */
  entryDate: string;
  /** 當日整體情緒（單選；空白起手時為 null）。 */
  mood: string | null;
  /** 筆記（HTML；空白起手時為 null）。 */
  notes: string | null;
}

/** 每日總結清單項目（feed 用；不含整包 notes，只帶純文字摘要）。 */
export interface DailySummaryListItem {
  entryDate: string;
  mood: string | null;
  /** 筆記純文字摘要（≤140 字；無筆記時為 null）。 */
  noteSnippet: string | null;
  noteTruncated?: boolean;
  screenshotCount?: number;
}

/** 警示情緒（徽章用琥珀色）；其餘情緒為正向（品牌綠）。Journal feed 與當日頁共用。 */
export const WARNING_MOODS: ReadonlySet<string> = new Set(['Greedy', 'Fearful', 'FOMO']);

/** 可選單日情緒（單選；canonical 值為英文，顯示走 i18n `journal.moods.*`）。順序照設計稿 08。 */
export const MOOD_OPTIONS = ['Calm', 'Patient', 'Greedy', 'Fearful', 'FOMO', 'Confident'] as const;

/**
 * 每日總結內容指紋：判斷「內容跟已存的比有沒有變」。
 * 理由與 `journalContentKey` 相同——編輯器不能靠 effect 執行順序決定該不該寫入，
 * 那個假設在 query 快取命中時會失效，憑空產生一筆使用者從沒寫過的紀錄。
 */
export function dailySummaryContentKey(mood: string | null, notes: string): string {
  // 前段是完整的 JSON 陣列，後段直接串接 HTML，避免每次按鍵再跳脫整份圖片。
  return JSON.stringify([mood]) + notes;
}

const SNIPPET_MAX = 140;

/**
 * 把日記 HTML 轉為純文字摘要（去標籤、壓縮空白、截 140 字）。
 * 對齊後端 <c>Common/Text/HtmlText.ToSnippet</c>；無可見文字（如純圖片）回傳 null。
 * mock 模式用於從整包 notes 推導 feed 摘要。
 */
export function toSnippet(html: string | null | undefined): string | null {
  return notePreview(html).noteSnippet;
}

/** 清單與搜尋共用，先去掉標籤與圖片，再解碼純文字。 */
export function plainNoteText(html: string | null | undefined): string | null {
  return readNoteText(html, 'search') || null;
}

/** 避免單看摘要長度，無法區分剛好塞滿與截斷的情況。 */
export function notePreview(html: string | null | undefined) {
  const text = plainNoteText(html);
  if (!text || text.length <= SNIPPET_MAX) return { noteSnippet: text, noteTruncated: false };
  const end = text.charCodeAt(SNIPPET_MAX - 1);
  const noteSnippet = text.slice(0, end >= 0xd800 && end <= 0xdbff ? SNIPPET_MAX - 1 : SNIPPET_MAX);
  return { noteSnippet, noteTruncated: true };
}
