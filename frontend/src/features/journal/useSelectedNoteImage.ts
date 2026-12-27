import { useEffect, useState, type RefObject } from 'react';
import { selectedImageIn } from '@/lib/notesImages';

/**
 * 追蹤筆記編輯區（contentEditable）目前選取的那張圖片；沒有選到圖片時回傳 null。
 * 用 `selectionchange` 監聽（單擊圖片、鍵盤選取、取消選取都會觸發），
 * 供工具列決定要不要顯示「放大／刪除圖片」。
 */
export function useSelectedNoteImage(rootRef: RefObject<HTMLElement | null>): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    function onSelectionChange() {
      const root = rootRef.current;
      const sel = document.getSelection();
      if (!root || !sel || sel.rangeCount === 0) {
        setImage(null);
        return;
      }
      setImage(selectedImageIn(sel.getRangeAt(0), root));
    }
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [rootRef]);

  return image;
}
