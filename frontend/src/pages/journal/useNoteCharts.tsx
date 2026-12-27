import { PORTFOLIO } from '@/lib/apiConfig';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type DragEvent, type MouseEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { isLightboxSrc } from '@/components/ImageLightbox/ImageLightbox';
import { compressImageFile, MAX_JOURNAL_IMAGES } from '@/lib/imagePaste';
import { countScreenshots } from '@/lib/noteText';
import { createReviewWriter } from '@/lib/reviewMarkup';
import { readReview, serializeReview } from '@/lib/chartReview';
import { linkHrefFromTarget, linkifyPlainText } from '@/lib/notesLinks';
import { sanitizeNotes } from '@/lib/sanitizeNotes';
import { createPortal } from 'react-dom';
import { ChartReview } from './ChartReview';
import styles from './ChartReview.module.css';

const images = (editor: HTMLElement) => Array.from(editor.querySelectorAll('img'))
  .filter(image => isLightboxSrc(image.getAttribute('src')));
const accept = 'image/png,image/jpeg,image/webp,image/gif';
const budget = 8 * 1024 * 1024;

export function useNoteCharts(
  ref: RefObject<HTMLDivElement>, ready: boolean, notes: string, sync: (html?: string) => void,
  date: string, draft: { status: string; demo: boolean },
  { symbol, strategies, markerQuery }: { symbol?: string; strategies?: string[]; markerQuery?: string },
) {
  const { t } = useTranslation();
  // 圖片格式或張數提示不能覆蓋關閉鈕。單獨提示，保留全域警告給交易刪除等動作。
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  const notify = (text: string) => setNotice({ text });
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4500);
    return () => clearTimeout(timer);
  }, [notice]);
  const input = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState<{
    root: HTMLDivElement; selected: HTMLImageElement; list: HTMLImageElement[];
    write: ReturnType<typeof createReviewWriter>; initialPin?: number;
  } | null>(null);
  const last = useRef<HTMLImageElement | null>(null);
  const caret = useRef<Range | null>(null);
  const generation = useRef(0);
  useLayoutEffect(() => {
    // 貼圖後從原本的插入處繼續寫，不把游標移回筆記開頭。
    if (selection || !caret.current) return;
    const range = caret.current;
    caret.current = null;
    if (ref.current?.contains(range.startContainer)) {
      ref.current.focus({ preventScroll: true });
      window.getSelection()?.collapse(range.startContainer, range.startOffset);
    }
  }, [ref, selection]);

  const select = useCallback((selected: HTMLImageElement | null, initialPin?: number) => {
    const root = ref.current;
    if (selected) last.current = selected;
    else { generation.current++; setNotice(null); }
    setSelection(selected && root
      ? { root, selected, list: images(root), initialPin, write: createReviewWriter(root, selected) }
      : null);
  }, [ref]);

  // 只在從搜尋首次進入時定位。一般內文也符合時維持原來的文字編輯頁。
  const initialSearch = useRef(markerQuery);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!ready || !root || !initialSearch.current) return;
    const query = initialSearch.current.toLowerCase();
    initialSearch.current = undefined;
    const matches = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').includes(query);
    if (matches(root.innerText)) return;
    for (const [index, image] of images(root).entries()) {
      const pin = readReview(image.dataset.review, index).pins.findIndex(item => matches(item.text));
      if (pin === -1) continue;
      select(image, pin);
      break;
    }
  }, [ready, ref, select]);
  const [busy, setBusy] = useState(false);
  const queue = useRef<Array<{ file: File; range?: Range }>>([]);
  const processing = useRef(false);
  const pastePoint = useRef<{ original: Range; next: Range } | null>(null);
  const pick = () => input.current?.click();

  async function add(files: File[], range?: Range) {
    const root = ref.current;
    if (!ready || !root || !files.length) return;
    if (PORTFOLIO) { notify(t('portfolio.fileDisabled')); return; }
    // 連續貼圖也依加入順序處理，完成縮圖前不忽略下一次貼上。
    const capacity = Math.max(0, MAX_JOURNAL_IMAGES - images(root).length - queue.current.length);
    if (files.length > capacity) notify(t('gallery.limit'));
    if (!capacity) return;
    // 同一位置連貼時，獨立的 Range 會一直留在第一張前面。共用隨插入而前移的尾端，
    // 另留原始位置供比對。使用者移到別行後則建立新的插入點。
    if (range) {
      const point = pastePoint.current;
      if (point && point.original.startContainer === range.startContainer &&
          point.original.startOffset === range.startOffset) {
        range = point.next;
      } else {
        pastePoint.current = { original: range.cloneRange(), next: range };
      }
    }
    queue.current.push(...files.slice(0, capacity).map(file => ({ file, range })));
    if (processing.current) return;
    const session = generation.current;
    processing.current = true;
    setBusy(true);
    try {
      let first: HTMLImageElement | undefined;
      while (queue.current.length) {
        const { file, range: position } = queue.current.shift()!;
        if (images(root).length >= MAX_JOURNAL_IMAGES) { notify(t('gallery.limit')); break; }
        try {
          if (!accept.split(',').includes(file.type)) throw new Error();
          let src = await compressImageFile(file);
          if (src.length > 1850000) src = await compressImageFile(file, 1400, .75);
          // 換日、切換交易或卸載時不能把延遲完成的圖片插到下一篇。
          if (ref.current !== root || !root.isConnected) return;
          const count = images(root).length;
          if (count >= MAX_JOURNAL_IMAGES) { notify(t('gallery.limit')); break; }
          if (!isLightboxSrc(src) || root.innerHTML.length + src.length > budget - 200000) {
            notify(t('gallery.tooLarge')); break;
          }
          const img = document.createElement('img');
          img.src = src;
          img.alt = '';
          img.dataset.review = serializeReview(readReview(undefined, count));
          if (position && root.contains(position.startContainer)) {
            position.insertNode(img);
            position.setStartAfter(img);
            position.collapse(true);
            caret.current = position;
          } else {
            root.appendChild(img);
          }
          first ??= img;
          sync();
        } catch {
          if (ref.current === root) notify(t('gallery.failed'));
        }
      }
      if (first && root.contains(first) && session === generation.current) select(first);
    } finally {
      pastePoint.current = null;
      queue.current.length = 0;
      processing.current = false;
      setBusy(false);
    }
  }

  function onPaste(e: ClipboardEvent) {
    e.preventDefault();
    if (!ready) return;
    const data = e.clipboardData;
    const files = Array.from(data.files);
    if (files.length) {
      const selected = window.getSelection();
      const range = selected?.rangeCount && ref.current?.contains(selected.focusNode)
        ? selected.getRangeAt(0).cloneRange() : undefined;
      range?.collapse(false);
      void add(files, range);
      return;
    }
    // 公開版只接受純文字，避免貼入夾帶截圖的 HTML。
    const html = PORTFOLIO ? '' : data.getData('text/html');
    const text = data.getData('text/plain');
    if (html) {
      const fragment = document.createElement('template');
      fragment.innerHTML = sanitizeNotes(html);
      let available = MAX_JOURNAL_IMAGES - images(ref.current!).length;
      for (const img of fragment.content.querySelectorAll('img')) {
        if (!img.hasAttribute('src') || available-- <= 0) img.remove();
      }
      if (available < 0) notify(t('gallery.limit'));
      if (fragment.innerHTML.length + ref.current!.innerHTML.length > budget) {
        notify(t('gallery.tooLarge')); return;
      }
      document.execCommand('insertHTML', false, sanitizeNotes(fragment.innerHTML));
    } else if (text) {
      const linked = linkifyPlainText(text);
      if (linked.hasLinks) document.execCommand('insertHTML', false, sanitizeNotes(linked.html));
      else document.execCommand('insertText', false, text);
    }
    sync();
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.removeAttribute('data-drop');
    void add(Array.from(e.dataTransfer.files));
  }

  function onClick(e: MouseEvent<HTMLDivElement>) {
    if (e.target instanceof HTMLImageElement) {
      e.preventDefault();
      if (ready && isLightboxSrc(e.target.getAttribute('src'))) select(e.target);
      return;
    }
    if (window.getSelection()?.isCollapsed === false) return;
    const href = linkHrefFromTarget(e.target, e.currentTarget);
    if (!href) return;
    e.preventDefault();
    window.open(href, '_blank', 'noopener,noreferrer');
  }

  const count = selection?.list.length ?? countScreenshots(notes);
  const attached = count > 0;
  const title = t(busy ? 'gallery.loading' : attached ? 'gallery.open' : 'gallery.add');
  const { root, selected, list = [] } = selection ?? {};
  const drop = {
    onDrop,
    onDragOver: (e: DragEvent) => {
      e.preventDefault();
      if (!PORTFOLIO && ready && e.dataTransfer.types.includes('Files')) e.currentTarget.setAttribute('data-drop', '');
    },
    onDragLeave: (e: DragEvent) => {
      if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) {
        e.currentTarget.removeAttribute('data-drop');
      }
    },
  };
  return {
    preview: styles.preview,
    editor: { onPaste, onClick, 'data-shots': count, ...drop },
    tool: <>
      {notice && createPortal(<div className={styles.feedback} role="alert">{notice.text}</div>, document.body)}
      {!PORTFOLIO && <input type="file" accept={accept} multiple hidden ref={input}
        onChange={e => { void add(Array.from(e.target.files ?? [])); e.target.value = ''; }} />}
      {(!PORTFOLIO || attached) && <button type="button" className={styles.attach} disabled={!ready || busy} data-hint={title}
        aria-label={title} data-attached={attached || undefined} {...drop} onClick={() => {
          const img = ref.current && (last.current && ref.current.contains(last.current)
            ? last.current : images(ref.current)[0]);
          if (img) select(img);
          else pick();
        }}>
        <Icon name={busy ? 'spinner' : 'image'} size={18} />
        {attached && !busy && <span aria-hidden="true">{count}</span>}
      </button>}
      {selected && root && list.includes(selected) && (
        <ChartReview date={date} demo={draft.demo} status={draft.status} symbol={symbol} strategies={strategies} images={list} current={selected}
          initialPin={selection?.initialPin} onSelect={select}
          onAdd={pick} busy={busy} onPaste={e => {
            if (e.clipboardData.files.length) { e.preventDefault(); void add(Array.from(e.clipboardData.files)); }
          }} drop={drop} onClose={() => select(null)}
          onSave={(image, review) => {
            if (ref.current !== root || !root.contains(image)) { notify(t('gallery.missing')); return; }
            if (!review) {
              image.remove();
              if (last.current === image) last.current = null;
              sync();
            } else if (selection && image === selected) {
              sync(selection.write(serializeReview(review), notes));
            }
          }} />
      )}
    </>,
  };
}
