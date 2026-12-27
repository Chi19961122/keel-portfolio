/**
 * 筆記（contentEditable）的超連結輔助。純函式，無 React 相依。
 *
 * 背景：筆記編輯器永遠是可編輯狀態，瀏覽器在 contentEditable 裡點 `<a>` 只會把游標放進去、
 * 不會開啟連結；貼上的純文字網址也不會自動變成連結。這裡提供兩件事：
 * 1. `linkHrefFromTarget`／`isOpenableHref`：點擊時找出要開啟的連結，且只放行 http／https／mailto
 *    （與消毒白名單一致；`javascript:`、`data:` 等一律不開）。
 * 2. `linkifyPlainText`：把貼上的純文字轉成安全的 HTML，網址包成 `<a>`。輸出仍會再過 `sanitizeNotes`。
 */

/** 網址比對：http(s):// 起頭，遇空白、引號、角括號與常見全形標點即停（中文句子裡的網址才不會把後面的字吞進去）。 */
const URL_RE = /https?:\/\/[^\s<>"'，。、；：！？）」』】]+/gi;

/** 網址尾端常見的半形標點不算網址的一部分（例如句尾的 `.`、`)`）。 */
const TRAILING_PUNCT_RE = /[.,;:!?)\]}]+$/;

const OPENABLE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** 這個 href 能不能由我們開啟：只放行 http／https／mailto（解析失敗或其他協定一律不放行）。 */
export function isOpenableHref(href: string | null | undefined): boolean {
  if (!href) return false;
  try {
    return OPENABLE_PROTOCOLS.has(new URL(href).protocol);
  } catch {
    return false;
  }
}

/**
 * 從點擊目標往上找 `<a>`（不超出 root），回傳可開啟的 href；找不到或不可開啟回 null。
 * 用 `getAttribute('href')` 取原始值（不是 `a.href` 的解析結果），再交給 `isOpenableHref` 驗證。
 */
export function linkHrefFromTarget(target: EventTarget | null, root: Element): string | null {
  if (!(target instanceof Element)) return null;
  const anchor = target.closest('a');
  if (!anchor || !root.contains(anchor)) return null;
  const href = anchor.getAttribute('href');
  return isOpenableHref(href) ? href : null;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * 把純文字轉成 HTML：文字跳脫、換行轉 `<br>`、網址包成 `<a href target="_blank">`。
 * 回傳 `hasLinks` 讓呼叫端決定要 insertHTML（有連結）還是維持原本的 insertText（沒有，不改行為）。
 */
export function linkifyPlainText(text: string): { html: string; hasLinks: boolean } {
  let hasLinks = false;
  let out = '';
  let last = 0;

  const pushText = (s: string) => {
    out += escapeHtml(s).replace(/\r?\n/g, '<br>');
  };

  for (const m of text.matchAll(URL_RE)) {
    const raw = m[0];
    const start = m.index ?? 0;
    const url = raw.replace(TRAILING_PUNCT_RE, '');
    if (!isOpenableHref(url)) continue;
    pushText(text.slice(last, start));
    out += `<a href="${escapeHtml(url)}" target="_blank">${escapeHtml(url)}</a>`;
    // 被修掉的尾端標點仍要照原樣留在文字裡。
    pushText(raw.slice(url.length));
    last = start + raw.length;
    hasLinks = true;
  }
  pushText(text.slice(last));
  return { html: out, hasLinks };
}
