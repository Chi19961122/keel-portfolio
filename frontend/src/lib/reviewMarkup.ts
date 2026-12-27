/**
 * 圖片檢視期間，同一張圖只會改變 data-review。以瀏覽器實際輸出的屬性作分界，
 * 連打時沿用前後文，避免每個字都要重新輸出整篇的 base64。每次仍立即更新 DOM 與草稿。
 * 關閉、換圖會換掉這個函式。新增了其他圖片、外部改稿或屬性不唯一時重讀整篇。
 */
export function createReviewWriter(editor: HTMLElement, image: HTMLImageElement) {
  const sample = document.createElement('img');
  let parts: { before: string; after: string; previous: string } | undefined;
  return (review: string, previous: string) => {
    image.dataset.review = review;
    sample.dataset.review = review;
    // 使用同一個 HTML 序列化器處理引號、& 與角括號，永遠不拼接原始 JSON。
    const attribute = sample.outerHTML.slice('<img'.length, -1);
    if (parts && previous === parts.previous) {
      parts.previous = parts.before + attribute + parts.after;
      return parts.previous;
    }
    const html = editor.innerHTML;
    const offset = html.indexOf(attribute);
    parts = offset >= 0 && html.indexOf(attribute, offset + 1) < 0
      ? { before: html.slice(0, offset), after: html.slice(offset + attribute.length), previous: html }
      : undefined;
    return html;
  };
}
