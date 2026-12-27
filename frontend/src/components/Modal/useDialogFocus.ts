import { useEffect, useLayoutEffect, useRef } from 'react';
import { pushLayer } from './layerStack';

/** 對話框與底部面板共用鍵盤焦點、巢狀浮層和 Esc 行為。 */
export function useDialogFocus(open: boolean, onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null);

  // onClose 以 ref 持有：呼叫端常以 inline 函式傳入（每次 render 新 identity），
  // 若直接列入 focus-trap effect 依賴，任何重渲染（如輸入中 setState）都會重跑 effect
  // 並把焦點搶回面板第一個可聚焦元素——contentEditable 打字打到一半失焦（實戰踩過）。
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  // 在瀏覽器可接收下一個按鍵之前完成焦點轉移。
  useLayoutEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const layer = pushLayer(); // 疊層：只有最上層回應 Esc／Tab（見 layerStack）

    const selector = 'button, [href], input, select, textarea, summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
    const available = (el: HTMLElement) =>
      !el.matches(':disabled, input[type="hidden"], [tabindex="-1"]') &&
      !el.closest('[hidden], [inert]') &&
      (el.checkVisibility?.({ visibilityProperty: true }) ?? true);
    const candidates = () => [...(panel?.querySelectorAll<HTMLElement>(selector) ?? [])];

    // 開啟時只檢查指定欄位。完整清單留到按 Tab 時再讀，包含後來才展開的控制項。
    const initial = [...(panel?.querySelectorAll<HTMLElement>('[data-initial-focus]') ?? [])]
      .find(el => el.matches(selector) && available(el));
    (initial ?? candidates().find(available) ?? panel)?.focus();

    function onKey(e: KeyboardEvent) {
      if (layer.isTop() === false) return; // 不是最上層：交給上層處理
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      // Tab 循環：把焦點鎖在面板內。
      const list = candidates().filter(available);
      if (list.length === 0 || !panel?.contains(document.activeElement)) {
        e.preventDefault();
        (list[0] ?? panel)?.focus();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (e.shiftKey === false && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      layer.release(() => previouslyFocused?.focus({ preventScroll: true }));
    };
  }, [open]);
  return panelRef;
}
