/**
 * 日記筆記（journal / daily summary 的 notes）HTML 消毒。
 *
 * 為什麼需要：notes 是富文本，以 `innerHTML` 寫進 contentEditable。使用者可能從
 * 惡意網頁複製一段看起來正常的內容貼進日記（paste-jacking），payload 存進 DB 後，
 * 之後每次開啟該日記都會在使用者**自己已登入的 session** 裡執行——可以讀 JWT、
 * 打 API、把交易資料送出去。這不是可以輕看的 self-XSS。
 *
 * 分層：
 * - 前端（本檔）在 render 前消毒，是**真正的防線**——DB 裡既有的髒資料只有這裡救得到，
 *   後端的寫入時消毒不會回溯清理既有列。
 * - 後端在寫入時消毒是縱深防禦。
 * 兩邊的白名單必須一致，權威清單見 `docs/ENGINEERING_SYSTEM.md`；
 * 任一邊要改，兩邊同一個 commit 一起改（比照前後端計算鏡射的規矩）。
 *
 * 失敗模式：移除不合白名單的節點／屬性但保留其文字內容，不整包拒絕——
 * 使用者不該因為貼了奇怪的東西就存不了日記。
 */
import DOMPurify from 'dompurify';

/**
 * 允許的標籤。
 * - 前段是 toolbar（bold/italic/underline）與 contentEditable 打字必然產生的（div/br/span）。
 * - 清單／標題／表格／連結是**貼上富文字**會帶進來的真實內容，砍掉等於洗掉使用者資料。
 * - 刻意不含 `font`：舊網頁的 `<font color>` 讓它降級成純文字，不為了保留呈現多開帶樣式的屬性面。
 */
const ALLOWED_TAGS = [
  'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'sub', 'sup', 'br', 'p', 'div', 'span',
  'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'a', 'img',
];

/**
 * 允許的屬性。
 *
 * `rel` 刻意**不**列入：它由下方 hook 在屬性過濾之後強制寫入，所以來源自帶的
 * `rel="evil"`（或空字串）會先被濾掉、我們補的才留下。放進白名單反而是退步。
 *
 * `style` 刻意**不**列入：CSP 的 `style-src` 未開 `'unsafe-inline'`，瀏覽器根本不會套用
 * HTML 裡的 style 屬性（實測：img 的 max-width/border-radius/margin 全部歸零），
 * 留著換不到任何呈現好處，只多養一塊 CSS 注入面。截圖的版面改由 CSS Modules 規則負責。
 */
const ALLOWED_ATTR = [
  'data-review', 'src', 'alt', 'width', 'height', 'href', 'title', 'target',
  'colspan', 'rowspan', 'align', 'class',
];

/** 一律移除的標籤。`svg` / `math` 被擋是刻意的：編輯器不可能產生，卻是腳本與 data: 的常見繞道載體。 */
const FORBID_TAGS = [
  'script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'textarea',
  'button', 'select', 'option', 'link', 'meta', 'base', 'template',
  'svg', 'math', 'noscript',
];

const FORBID_ATTR = ['srcset', 'formaction', 'xlink:href', 'style'];

/**
 * `<img src>` 允許的格式：只放行本站產生的內嵌截圖（`imagePaste.ts` 的
 * `canvas.toDataURL('image/jpeg', …)` 產物）。
 *
 * 刻意**大小寫敏感**且**不 trim**：canvas.toDataURL 固定輸出小寫 `data:image/jpeg;base64,`，
 * 嚴格比對即 fail-closed（實測 `"  DaTa:image/SVG+xml;base64,…"` 會被拔掉 src）。
 * 後端要以相同語意實作，否則兩邊行為分歧。
 *
 * 特別注意：**不能靠 DOMPurify 的 `ALLOWED_URI_REGEXP` 做這件事**，原因見下方 CONFIG 註解。
 */
const IMG_SRC_RE = /^data:image\/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/=\s]*$/;

const CONFIG: Parameters<typeof DOMPurify.sanitize>[1] = {
  ALLOWED_TAGS,
  ALLOWED_ATTR,
  FORBID_TAGS,
  FORBID_ATTR,
  ALLOW_DATA_ATTR: false,
  // 移除節點但保留文字內容。
  KEEP_CONTENT: true,
  //
  // 刻意**不**覆寫 `ALLOWED_URI_REGEXP`（保留 DOMPurify 久經審計的預設值）。實測過三個理由：
  //
  // 1. 覆寫**擋不住** `data:image/svg+xml`。DOMPurify 有一條 DATA_URI_TAGS 分支：tag 是
  //    img/video/audio/source/track 且屬性是 src 時，任何 `data:` 值一律放行、完全繞過本正則。
  // 2. 覆寫**擋不住**遠端 `<img src="https://…">`。本正則是全域、不分標籤的，而 `<a href>`
  //    需要 https，同一條正則不可能同時做到「a 可以 https、img 不行」。
  // 3. 更糟的是覆寫會**吃掉所有非 URI 屬性**。DOMPurify 會把每個不在內建 URI_SAFE_ATTRIBUTES
  //    裡的屬性值拿去比對本正則，預設正則有兜底分支所以 `2` / `_blank` / `left` 通得過，
  //    自訂的嚴格正則沒有 —— 實測 `colspan` / `rowspan` / `align` / `width` / `height` /
  //    `target` 會全數被刪。那不是防護失效，是**資料損毀**，而且安靜到不做 bisect 找不到。
  //
  // 以上三點改由下方的 per-tag hook 處理。
};

let hooksInstalled = false;

function ensureHooks(): void {
  if (hooksInstalled) return;
  hooksInstalled = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    // img：只留本站產生的內嵌截圖。不合規者拔掉 src 留空殼 <img>（不拔整個節點），
    // 後端須採同一行為，否則跨前後端逐字元比對會失敗。
    if (node.nodeName !== 'IMG' || !node.hasAttribute('src')) node.removeAttribute('data-review');
    if (node.nodeName === 'IMG' && node.hasAttribute('src')) {
      if (!IMG_SRC_RE.test(node.getAttribute('src') ?? '')) {
        node.removeAttribute('src');
        node.removeAttribute('data-review');
      }
    }
    // 外連一律補 noopener/noreferrer：日記是 contentEditable ＋ 700ms debounce 自動存檔，
    // 若連結在同分頁開啟，使用者點一下就離開 SPA，尚未 flush 的筆記會遺失。
    if (node.nodeName === 'A' && node.hasAttribute('target')) {
      node.setAttribute('rel', 'noopener noreferrer');
    }
  });
}

/**
 * 消毒 notes HTML。null / undefined / 空字串一律回空字串（兩邊行為要一致，不要一邊 null 一邊 ''）。
 *
 * 冪等：`sanitizeNotes(sanitizeNotes(x)) === sanitizeNotes(x)`，
 * 這條有測試把關——資料會反覆走「render 消毒 → 編輯 → 存 → 寫入消毒 → 讀回 → render 消毒」，
 * 只要不冪等，日記會在每次開關之間慢慢腐爛，而且腐爛得非常慢、沒人查得出來。
 */
export function sanitizeNotes(html: string | null | undefined): string {
  if (!html) return '';
  ensureHooks();
  return DOMPurify.sanitize(html, CONFIG) as string;
}
