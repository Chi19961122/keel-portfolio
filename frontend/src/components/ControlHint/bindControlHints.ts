// 優先取畫面指定的短名稱。表格圖例和縮寫沿用讀屏名稱，日曆、圖表保留原有預覽。
const targets = [
  '[data-hint]', 'button[aria-label]:not([data-date])', 'summary[aria-label]', 'th[aria-label]',
  'dt[aria-label]', 'abbr[aria-label]', 'h3[aria-label]', '[role="img"][aria-label]',
  'a[aria-label]', 'input[aria-label][type="search"]',
].join(',');

function anchor(node: EventTarget | null) {
  return node instanceof Element ? node.closest<HTMLElement | SVGElement>(targets) : null;
}

function nameOf(el: Element) {
  if (el.matches('[aria-expanded=true][aria-haspopup], [role=combobox][aria-expanded=true]')) return '';
  const hint = el.getAttribute('data-hint');
  if (hint != null) return hint;
  const text = el.getAttribute('aria-label') ?? '';
  // 完整文字已在按鈕上時不再重複，省略的長名稱仍可核對。
  return text === el.textContent?.trim() && el.scrollWidth <= el.clientWidth ? '' : text;
}

/** 正式介面與獨立紙鍵共用指標、鍵盤、定位和關閉規則。 */
export function bindControlHints(root: HTMLElement, tip: HTMLElement) {
  let current: ReturnType<typeof anchor> = null;
  let timer: number | undefined;
  let keyboard = false;
  const observer = new MutationObserver(() => {
    if (!current || nameOf(current) !== tip.textContent) clear();
  });
  const size = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (!current?.getClientRects().length) clear();
  }) : null;

  function clear() {
    if (!current) return;
    window.clearTimeout(timer);
    current = null;
    observer.disconnect();
    size?.disconnect();
    if (tip.popover && tip.isConnected) tip.hidePopover();
    tip.hidden = true;
    tip.textContent = '';
  }
  function schedule(target: ReturnType<typeof anchor>, delay: number, pointer?: PointerEvent) {
    if (target === current) return;
    clear();
    if (!target) return;
    current = target;
    timer = window.setTimeout(() => {
      const name = nameOf(target);
      if (!name || !target.isConnected || !target.getClientRects().length) return clear();
      const box = target.getBoundingClientRect();
      const view = document.documentElement;
      if (box.bottom <= 0 || box.right <= 0 || box.top >= view.clientHeight || box.left >= view.clientWidth) return clear();
      // 混合觸控裝置也能用滑鼠，瀏覽器可能沒有套用 :hover。
      if (pointer) {
        const owner = target.getRootNode();
        const surface = owner instanceof ShadowRoot ? owner : target.ownerDocument;
        if (!target.contains(surface.elementFromPoint(pointer.clientX, pointer.clientY))) return clear();
      } else if (!target.matches(':focus-within')) return clear();
      const middle = box.left + box.width / 2;
      const margin = 8;
      tip.textContent = name;
      tip.hidden = false;
      if (tip.popover) tip.showPopover();
      const width = tip.offsetWidth;
      const height = tip.offsetHeight;
      const x = Math.max(margin, Math.min(view.clientWidth - width - margin, middle - width / 2));
      const above = box.top >= height + margin * 2;
      const y = above ? box.top - height - margin : box.bottom + margin;
      tip.style.left = Math.round(x) + 'px';
      tip.style.top = Math.round(Math.max(margin, Math.min(view.clientHeight - height - margin, y))) + 'px';
      tip.style.setProperty('--tip-x', Math.max(12, Math.min(width - 12, middle - x)) + 'px');
      tip.dataset.side = above ? 'top' : 'bottom';
      observer.observe(target, { attributes: true, attributeFilter: ['aria-label', 'aria-expanded', 'data-hint'] });
      size?.observe(target);
    }, delay);
  }
  function enter(e: PointerEvent) {
    if (e.pointerType === 'touch' || e.buttons) return;
    schedule(anchor(e.target), 360, e);
  }
  function leave(e: PointerEvent) {
    if (current && current !== anchor(e.relatedTarget)) clear();
  }
  function focus(e: FocusEvent) {
    if (keyboard) schedule(anchor(e.target), 130);
  }
  function key(e: KeyboardEvent) {
    keyboard = e.key === 'Tab' || e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End';
    clear();
  }
  function down() {
    keyboard = false;
    clear();
  }
  const events = new AbortController();
  const options = { capture: true, signal: events.signal };
  root.addEventListener('pointerover', enter, options);
  root.addEventListener('pointerout', leave, options);
  document.addEventListener('pointerdown', down, options);
  document.addEventListener('pointercancel', clear, options);
  document.addEventListener('keydown', key, options);
  root.addEventListener('focusin', focus, options);
  root.addEventListener('focusout', clear, options);
  // 自動捲動定位有時在 pointerover 後才派發 scroll。已顯示的立即收起，
  // 尚在等候的由計時器再核對指標、焦點和可見範圍，避免第一次停留漏掉。
  window.addEventListener('scroll', () => { if (!tip.hidden) clear(); }, options);
  window.addEventListener('resize', clear, options);
  window.addEventListener('blur', clear, options);
  return () => {
    events.abort();
    clear();
  };
}
