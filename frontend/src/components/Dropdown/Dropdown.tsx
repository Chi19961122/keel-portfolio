import { useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { useFloatingPosition } from '@/lib/useFloatingPosition';
import { useFloatingOutsideClick } from '@/lib/useFloatingOutsideClick';
import styles from './Dropdown.module.css';

/**
 * 值型選項：`value` 是選中後 `onChange` 送出的識別值（例如帳戶 id），`label` 是畫面顯示文字。
 * 兩者分離的原因見 `Dropdown` 的元件註解——顯示文字可能撞名，識別值不能撞。
 */
export interface DropdownOption {
  value: string;
  label: string;
}

interface Props {
  /**
   * 選項清單。兩種寫法：
   * - `string[]`（既有用法，維持不變）：字串同時是識別值也是顯示文字，例如標籤清單。
   * - `DropdownOption[]`（值型）：識別值與顯示文字分離，用於「顯示文字可能撞名，
   *   但送出的值不能選錯」的情境（例如帳戶——見 `lib/accountLabel.ts` 撞名消歧的註解）。
   */
  options: string[] | DropdownOption[];
  value: string;
  onChange: (value: string) => void;
  label: string;
  initialFocus?: boolean;
  disabled?: boolean;
  triggerRef?: Ref<HTMLButtonElement>;
  /** 收合時的簡稱。選單、滑鼠提示與無障礙描述仍保留完整選項。 */
  triggerText?: string;
  /** 圖示篩選器始終留有選取值的寬度，避免改動相鄰操作。 */
  filterIcon?: IconName;
  invalid?: boolean;
  describedBy?: string;
  required?: boolean;
  placeholder?: string;
  /** 篩選列用小型觸發鈕；選項面板仍需容納較長的值。 */
  compact?: boolean;
  /**
   * 可搜尋模式（combobox）：觸發鈕改為可直接輸入的文字框，輸入即即時過濾清單；
   * 允許輸入清單以外的自由文字（不強制選單內選項），用於 instruments 下拉（symbol 可自由輸入）。
   */
  searchable?: boolean;
}

// 桌機可完整顯示七個一般選項，觸控版約六個。
const PANEL_MAX_HEIGHT = 294;

/** 把兩種 `options` 寫法統一成 `DropdownOption[]`；字串選項的 value/label 相同。 */
function normalizeOptions(options: string[] | DropdownOption[]): DropdownOption[] {
  return options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
}

/**
 * 自訂下拉選單。觸發鈕含 chevron，點外部關閉；
 * 支援鍵盤操作（↑↓ 移動、Enter 選取、Esc 關閉）。對應 DESIGN_GUIDELINES 第 5 節。
 * `searchable` 時改為 combobox：觸發鈕本身可輸入文字，即時過濾清單，且允許自由文字。
 *
 * **選擇的正確性走 `value`，顯示走 `label`，兩者不得混用**（#22 verify-account 驗收 REFUTED
 * 第三輪的架構裁定）：舊版只吃 `string[]`，選項的顯示文字同時也是送出值，一旦兩個選項
 * 顯示文字撞名（例如兩個帳戶都叫「50K」），`Array.find((o) => o.label === 選到的文字)`
 * 永遠取第一個相符——使用者選第二列，送出的卻是第一列的值，且這個誤記在畫面上完全
 * 看不出來。`DropdownOption[]` 寫法讓呼叫端直接把識別值（如帳戶 id）放進 `onChange`，
 * 不必也不該再做「顯示文字 → id」的反查；顯示文字撞不撞名只影響好不好讀，不影響選對選錯。
 *
 * 選單面板 portal 到 `document.body` 並用 `position:fixed` 定位（見 useFloatingPosition）：
 * 避免面板在 Modal 內把 `.panel` 的 overflow-y 撐出捲軸（曾實際發生於 Add/Edit Trade 的 Tag 下拉）。
 */
export function Dropdown({
  options, value, onChange, label, placeholder, searchable = false, compact = false, initialFocus, invalid, required, describedBy,
  disabled, triggerRef, triggerText, filterIcon,
}: Props) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const prefix = useRef({ text: '', at: 0 });
  const viaPointer = useRef(false);
  const normalized = normalizeOptions(options);
  const trimmedQuery = query.trim().toLowerCase();
  const filtered = searchable && trimmedQuery
    ? normalized.filter((opt) => opt.label.toLowerCase().includes(trimmedQuery))
    : normalized;
  const expanded = open && !disabled && filtered.length > 0;
  const highlight = Math.max(0, filtered.findIndex((opt) => opt.value === (highlighted ?? value)));
  const pos = useFloatingPosition(rootRef, expanded, PANEL_MAX_HEIGHT, filterIcon || compact ? 252 : undefined, true);

  const closeMenu = () => {
    prefix.current = { text: '', at: 0 };
    viaPointer.current = false;
    setOpen(false);
    setQuery('');
    setHighlighted(null);
  };
  useFloatingOutsideClick([rootRef, menuRef], open, closeMenu);

  // 鍵盤移動僅改變待選項目。按下 Enter 或點擊才將識別值交給表單。
  const positioned = !!pos;
  useLayoutEffect(() => {
    const list = menuRef.current;
    const option = list?.children[highlight];
    if (!list || !(option instanceof HTMLElement) || viaPointer.current) return;
    // 只捲選單本身，避免 scrollIntoView 同時推動表單或整頁。
    const top = option.offsetTop - 6;
    const bottom = option.offsetTop + option.offsetHeight + 6;
    if (top < list.scrollTop) list.scrollTop = Math.max(0, top);
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [expanded, highlight, positioned, pos?.maxHeight]);

  const choose = (opt: DropdownOption) => {
    onChange(opt.value);
    closeMenu();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Tab') {
      closeMenu();
      return;
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      closeMenu();
      return;
    }
    viaPointer.current = false;
    // 在不可自由輸入的清單沿用鍵盤快速定位。只移動待選項目，Enter 才確認。
    if (!searchable && !e.altKey && !e.ctrlKey && !e.metaKey && e.key.length === 1 && e.key !== ' ') {
      e.preventDefault();
      const now = e.timeStamp;
      const key = e.key.normalize('NFKC').toLowerCase();
      const previous = now - prefix.current.at < 700 ? prefix.current.text : '';
      const repeat = previous === key;
      const text = repeat ? key : previous + key;
      prefix.current = { text, at: now };
      const start = repeat ? highlight + 1 : 0;
      const matches = (opt: DropdownOption) => opt.label.normalize('NFKC').toLowerCase().startsWith(text);
      const next = filtered.find((opt, index) => index >= start && matches(opt))
        ?? (repeat ? filtered.find(matches) : undefined);
      if (next) {
        setOpen(true);
        setHighlighted(next.value);
      }
      return;
    }
    if (!expanded) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (!searchable && ['Home', 'End'].includes(e.key))) {
        if (e.key === 'Home' || e.key === 'End') setHighlighted(filtered[e.key === 'Home' ? 0 : filtered.length - 1].value);
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Enter' || (!searchable && e.key === ' ')) {
      e.preventDefault();
      choose(filtered[highlight]);
      return;
    }
    let next: number;
    if (e.key === 'ArrowDown') next = Math.min(filtered.length - 1, highlight + 1);
    else if (e.key === 'ArrowUp') next = Math.max(0, highlight - 1);
    else if (!searchable && e.key === 'End') next = filtered.length - 1;
    else if (!searchable && e.key === 'Home') next = 0;
    else return;
    e.preventDefault();
    setHighlighted(filtered[next].value);
  };

  const triggerLabel = normalized.find((opt) => opt.value === value)?.label ?? value;
  const optionId = (i: number) => `${menuId}-option-${i}`;
  const control = {
    role: 'combobox',
    'data-initial-focus': initialFocus || undefined,
    'aria-label': label,
    'aria-invalid': invalid,
    'aria-describedby': describedBy,
    'aria-required': required,
    'aria-expanded': expanded,
    'aria-controls': expanded ? menuId : undefined,
    'aria-activedescendant': expanded ? optionId(highlight) : undefined,
    onKeyDown,
    onBlur: closeMenu,
  };
  return (
    <div className={styles.root} ref={rootRef} data-dropdown-root="true">
      {searchable ? (
        <input
          {...control}
          className={`${styles.trigger} ${styles.searchInput} mono`}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          aria-autocomplete="list"
          onFocus={(e) => {
            e.target.select();
            setOpen(true);
          }}
          onChange={(e) => {
            const next = e.target.value.toUpperCase();
            onChange(next);
            setQuery(next);
            setHighlighted(null);
            setOpen(true);
          }}
        />
      ) : (
        <button
          {...control}
          ref={triggerRef}
          type="button"
          value={value}
          data-filter={filterIcon}
          data-selected={value !== '' || undefined}
          data-hint={[label, triggerLabel || placeholder].filter(Boolean).join(' · ')}
          className={`${styles.trigger} ${compact ? styles.compact : ''} ${compact && value ? styles.active : ''}`}
          aria-description={triggerLabel || placeholder}
          aria-haspopup="listbox"
          disabled={disabled || !options.length}
          onClick={(e) => {
            e.currentTarget.focus({ preventScroll: true });
            if (open) closeMenu();
            else setOpen(true);
          }}
        >
          {filterIcon && <Icon name={filterIcon} size={17} />}
          <span className={value ? styles.value : styles.placeholder}>{triggerText ?? (triggerLabel || placeholder)}</span>
          <Icon className={styles.chevron} name="chevronDown" size={15} />
        </button>
      )}
      {expanded && pos && createPortal(
        <div
          role="listbox"
          id={menuId}
          aria-label={label}
          ref={menuRef}
          className={styles.menu}
          data-placement={pos.placement}
          style={{ position: 'fixed', left: pos.left, width: pos.width, maxHeight: pos.maxHeight, top: pos.top, bottom: pos.bottom }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {filtered.map((opt, i) => (
            <div
              key={opt.value}
              id={optionId(i)}
              role="option"
              aria-selected={opt.value === value}
              data-value={opt.value}
              className={`${styles.option} ${opt.value === value ? styles.optionActive : ''} ${i === highlight ? styles.optionHighlight : ''}`}
              onMouseMove={() => {
                viaPointer.current = true;
                setHighlighted(opt.value);
              }}
              onClick={() => choose(opt)}
            >
              <span>{opt.label}</span>
              {value === opt.value && <Icon name="check" size={17} />}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
