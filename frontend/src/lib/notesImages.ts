/**
 * 筆記（contentEditable）裡「選取到一張圖片」的判斷。純函式，無 React 相依。
 *
 * 在 contentEditable 裡點圖片時，瀏覽器會把整張圖選成一個 Range：
 * startContainer === endContainer（圖片的父節點），endOffset − startOffset === 1，
 * 且 childNodes[startOffset] 就是那張 `<img>`。只有這個形狀才算「選取了圖片」——
 * 選一段文字、游標在圖片旁邊（collapsed）、同時選到圖片與文字，都不算（避免誤顯示刪除圖片按鈕）。
 */
export function selectedImageIn(range: Range, root: Element): HTMLImageElement | null {
  if (range.collapsed) return null;
  if (range.startContainer !== range.endContainer) return null;
  if (range.endOffset - range.startOffset !== 1) return null;
  const node = range.startContainer.childNodes[range.startOffset];
  if (node instanceof HTMLImageElement && root.contains(node)) return node;
  return null;
}

/**
 * 刪除一張圖片，並把游標（collapsed）放回它原本的位置。
 *
 * 為什麼要自己放游標：圖片被程式移除後，瀏覽器不一定會再觸發 `selectionchange`，
 * 追蹤「目前選取圖片」的狀態就會一直指著已不在 DOM 裡的圖片，工具列的「放大／刪除圖片」跟著殘留。
 * 主動把 selection 換成游標，狀態才會清掉，使用者也能接著在原處繼續打字。
 */
export function deleteImageKeepCaret(img: HTMLImageElement): void {
  const parent = img.parentNode;
  if (!parent) return;
  const doc = img.ownerDocument;
  const index = Array.prototype.indexOf.call(parent.childNodes, img) as number;
  img.remove();
  const sel = doc.getSelection();
  if (!sel) return;
  const range = doc.createRange();
  range.setStart(parent, Math.min(index, parent.childNodes.length));
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

/** 把一張圖片選成單一 Range（單擊圖片時呼叫，讓 Delete／Backspace 與「刪除圖片」都作用在它身上）。 */
export function selectImage(img: HTMLImageElement): void {
  const sel = img.ownerDocument.getSelection();
  if (!sel) return;
  const range = img.ownerDocument.createRange();
  range.selectNode(img);
  sel.removeAllRanges();
  sel.addRange(range);
}
