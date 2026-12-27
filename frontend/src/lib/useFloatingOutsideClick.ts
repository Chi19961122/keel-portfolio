import { useEffect, type RefObject } from 'react';

/**
 * 統一「portal 化浮層」（Dropdown 一般／searchable、SingleDatePicker）的點外部關閉＋Esc 關閉。
 *
 * 根因（T-901）：面板 portal 到 `document.body` 後，觸發鈕（root）與面板（menu）在真實 DOM 上
 * 是彼此獨立的子樹；Modal 的遮罩用 `onMouseDown={onClose}` 關閉、面板本身用
 * `onMouseDown={(e) => e.stopPropagation()}` 擋下（避免點面板內容誤觸關閉 Modal）。
 * React 合成事件的 `stopPropagation()` 會連帶呼叫 `nativeEvent.stopPropagation()`，
 * 於是原本掛在 **bubble 階段**的 `document` mousedown 監聽（舊寫法）永遠收不到「點 Modal 面板
 * 空白處」這類事件——事件在 Modal 面板這層就被攔停，根本冒不到 document。
 * 改成掛在 **capture 階段**（第三參數 `true`）即可解決：capture 由 window/document 由上往下
 * 觸發，發生在事件抵達目標、任何 bubble 階段的 `stopPropagation()` 執行「之前」，因此不受影響。
 */
export function useFloatingOutsideClick(
  refs: RefObject<HTMLElement | null>[],
  active: boolean,
  onOutside: () => void,
) {
  useEffect(() => {
    if (!active) return;

    function handleMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (refs.some((ref) => ref.current?.contains(target))) return;
      // 點在對話框遮罩時只收起選單，避免同一次操作丟失底層表單。
      if (target instanceof Element && target.hasAttribute('data-modal-overlay')) e.preventDefault();
      onOutside();
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      onOutside();
    }

    // capture:true——理由見上方註解：不受 Modal 面板 stopPropagation 影響。
    document.addEventListener('mousedown', handleMouseDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs 為穩定 ref 物件陣列，onOutside 常為呼叫端 inline 函式
  }, [active]);
}
