/**
 * Journal 貼圖處理：4 張上限計數與自動壓縮。
 *
 * 純函式（scaleDimensions / countImagesInHtml）可獨立單元測試；
 * compressImageFile 依賴瀏覽器 Image/canvas，屬薄殼，node 測試不涵蓋。
 */

/** 每筆交易日記的貼圖張數上限（含既有已存的大圖，一律算進計數）。 */
export const MAX_JOURNAL_IMAGES = 4;

/** 壓縮縮圖長邊上限（px）。 */
export const MAX_IMAGE_LONG_EDGE = 1600;

/** 壓縮輸出 JPEG 品質。 */
export const IMAGE_JPEG_QUALITY = 0.85;

/**
 * 計算縮圖目標尺寸：長邊上限 max、等比縮放。
 * 小圖（長邊 ≤ max）不放大，原尺寸回傳。
 */
export function scaleDimensions(
  width: number,
  height: number,
  max: number = MAX_IMAGE_LONG_EDGE,
): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= 0 || longEdge <= max) {
    return { width, height };
  }
  const scale = max / longEdge;
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

/**
 * 數 HTML 字串內 `<img>` 標籤數量。
 * 用於貼上前判斷是否已達上限；既有已存的大圖照樣算進。
 */
export function countImagesInHtml(html: string | null | undefined): number {
  if (!html) return 0;
  const matches = html.match(/<img\b/gi);
  return matches ? matches.length : 0;
}

/**
 * 將圖片檔經 canvas 縮圖後輸出為 JPEG base64 data URL。
 * 長邊 ≤ max（小圖不放大）、品質 quality。
 * GIF/透明 PNG 統一轉 JPEG（失去動畫/透明，截圖場景可接受）。
 *
 * 依賴瀏覽器 Image/canvas，故不在 node 單元測試涵蓋範圍；
 * 尺寸決策抽到 scaleDimensions 以便測試。
 */
export function compressImageFile(
  file: File,
  max: number = MAX_IMAGE_LONG_EDGE,
  quality: number = IMAGE_JPEG_QUALITY,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const { width, height } = scaleDimensions(img.naturalWidth, img.naturalHeight, max);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('canvas 2d context unavailable'));
        return;
      }
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image load failed'));
    };
    img.src = url;
  });
}
