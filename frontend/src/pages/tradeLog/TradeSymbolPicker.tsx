import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { useFloatingOutsideClick } from '@/lib/useFloatingOutsideClick';
import { useFloatingPosition } from '@/lib/useFloatingPosition';
import styles from './TradeSymbolPicker.module.css';

interface Props {
  symbol: string;
  symbols: string[];
  query: string;
  onQuery: (text: string) => void;
  onSelect: (symbol: string) => void;
  initialFocus: boolean;
  invalid: boolean;
  describedBy?: string;
  children: ReactNode;
}

/** 搜尋與成交商品分離。只接受點選、鍵盤明確選取或完整代號，不猜測相似的合約。 */
export function TradeSymbolPicker({
  symbol, symbols, query, onQuery, onSelect, initialFocus, invalid, describedBy, children,
}: Props) {
  const { t } = useTranslation();
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState<string | null>(null);
  const term = query.trim().toUpperCase();
  const exact = symbols.find(code => code.toUpperCase() === term);
  const matches = term ? symbols.filter(code => code !== exact && code.toUpperCase().includes(term)) : symbols;
  const items = exact ? [exact, ...matches] : matches;
  const active = items.indexOf(cursor ?? exact ?? (term ? '' : symbol));
  const expanded = open && !!symbols.length;
  const pos = useFloatingPosition(root, expanded, 252, 324, true);
  const positioned = !!pos;
  const optionId = (index: number) => `${listId}-${index}`;
  function close() {
    setOpen(false);
    setCursor(null);
  }
  useFloatingOutsideClick([root, menu], expanded, close);

  useLayoutEffect(() => {
    const list = menu.current;
    const item = list?.querySelector<HTMLElement>('[data-active="true"]');
    if (!list || !item) return;
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop - 6;
    else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight + 6;
    }
  }, [active, positioned, pos?.maxHeight, term]);

  const choose = (code: string) => {
    onSelect(code);
    close();
  };

  return (
    <div className={styles.root} ref={root}>
      <div className={styles.trigger} data-hint={t('tradelog.searchSymbol')}>
        <input
          data-empty={!symbol || undefined}
          ref={input}
          type="text"
          role="combobox"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="search"
          data-trade-field="symbol"
          data-initial-focus={initialFocus || undefined}
          aria-label={t('tradelog.searchSymbol')}
          aria-description={symbol ? t('tradeForm.symbolPrevious', { symbol }) : t('tradeForm.noSymbol')}
          aria-required="true"
          aria-invalid={invalid}
          aria-describedby={describedBy}
          aria-autocomplete="list"
          aria-controls={expanded ? listId : undefined}
          aria-expanded={expanded}
          aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
          value={query || (open ? '' : symbol)}
          placeholder={open && symbol ? symbol : t('tradeForm.symbol')}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={close}
          onChange={e => {
            onQuery(e.target.value);
            setCursor(null);
            setOpen(true);
          }}
          onKeyDown={e => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape' && (open || query)) {
              e.preventDefault();
              onQuery('');
              close();
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (active >= 0 && (expanded || exact)) choose(items[active]);
              else setOpen(true);
            } else if (!open && !query && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
              e.currentTarget.select();
            } else if (expanded && !query && ['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
              e.preventDefault();
              const start = e.key === 'Home' || e.key === 'End';
              const forward = e.key === 'ArrowRight' || e.key === 'End';
              const next = start ? (forward ? items.length - 1 : 0) : active + (forward ? 1 : -1);
              setCursor(items[next] ?? items[active] ?? null);
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setOpen(true);
              const down = e.key === 'ArrowDown';
              const step = term || !expanded ? 1 : 4;
              const next = active < 0 ? (down ? 0 : items.length - 1) : active + (down ? step : -step);
              setCursor(items[next] ?? items[active] ?? null);
            }
          }}
        />
        <button type="button" tabIndex={-1} className={styles.toggle}
          aria-label={t(query ? 'tradeForm.symbolClear' : 'tradeForm.selectSymbol')}
          onMouseDown={e => e.preventDefault()}
          onClick={() => {
            if (!query && expanded) return close();
            onQuery('');
            setCursor(null);
            input.current?.focus();
            setOpen(true);
          }}>
          <Icon name={query ? 'close' : 'chevronDown'} size={query ? 16 : 18} />
        </button>
      </div>
      {children}
      {expanded && pos && createPortal(
        <div className={styles.panel} ref={menu} data-placement={pos.placement}
          style={{ left: pos.left, width: pos.width, maxHeight: pos.maxHeight, top: pos.top, bottom: pos.bottom }}
          onMouseDown={e => e.preventDefault()}>
          {term && (
            <div role="status" className={styles.hint}>
              {exact ? t('tradeForm.symbolExact', { symbol: exact })
                : t(items.length ? 'tradeForm.symbolPartial' : 'tradeForm.symbolMissing')}
              {symbol && ' · ' + t('tradeForm.symbolPrevious', { symbol })}
            </div>
          )}
          <div role="listbox" id={listId} aria-label={t('tradeForm.symbol')} className={styles.grid}>
            {items.map((code, index) => (
              <div key={code} role="option" id={optionId(index)} aria-selected={symbol === code}
                data-active={index === active} onClick={() => choose(code)}>{code}</div>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
