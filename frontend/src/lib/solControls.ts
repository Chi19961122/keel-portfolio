/** 摺紙量尺只對長度取絕對值，旁邊的數字和正負號由資料層負責。 */
export function foldShare(value: number, maximum: number) {
  if (!Number.isFinite(value) || !Number.isFinite(maximum) || maximum <= 0) return 0;
  return Math.min(1, Math.abs(value) / maximum);
}

/** 左右鍵循環移動焦點。Enter / 空格交給原生按鈕啟用。 */
export function nextPaperKey(key: string, index: number, count: number) {
  if (index < 0 || index >= count) return undefined;
  switch (key) {
    case 'ArrowRight': return (index + 1) % count;
    case 'ArrowLeft': return (index + count - 1) % count;
    case 'Home': return 0;
    case 'End': return count - 1;
  }
}
