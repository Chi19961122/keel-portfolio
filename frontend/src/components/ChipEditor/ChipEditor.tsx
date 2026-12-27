import { strategyLabel } from '@/lib/strategy';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import styles from './ChipEditor.module.css';

interface Props {
  items: string[];
  readOnly?: boolean;
  onAdd: (value: string) => Promise<string | null>;
  onRemove: (value: string) => Promise<string | null>;
  placeholder: string;
}

/** 只有伺服器確認後才變更清單，失敗保留輸入並在原處重試。 */
export function ChipEditor({ items, readOnly = false, onAdd, onRemove, placeholder }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  const submit = async (remove?: string) => {
    const value = remove ?? text.trim();
    if (readOnly || pending.current || !value) return;
    pending.current = true;
    setError(null);
    setBusy(true);
    try {
      const message = await (remove ? onRemove(value) : onAdd(value));
      setError(message);
      if (!message && !remove) setText('');
      if (!remove || !message) input.current?.focus({ preventScroll: true });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  return (
    <div aria-busy={busy}>
      {!readOnly && (
        <form className={styles.entry} onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <input
            ref={input}
            className={styles.input}
            value={text}
            aria-label={placeholder}
            placeholder={placeholder}
            readOnly={busy}
            onChange={(event) => { setText(event.target.value); setError(null); }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault();
            }}
          />
          <button type="submit" className={styles.add} disabled={busy || !text.trim()} aria-label={t('settings.tagSubmit')}>
            <Icon name="plus" size={20} />
          </button>
        </form>
      )}
      {error && <div className={styles.error} role="alert">{error}</div>}
      {busy && <div className={styles.pending} role="status">{t('journal.saving')}</div>}
      <div className={styles.wrap}>
        {items.map((item) => (
          <span key={item} className={styles.chip}>
            {strategyLabel(item, t)}
            {!readOnly && (
              <button type="button" className={styles.remove} aria-disabled={busy}
                onClick={() => void submit(item)} aria-label={t('tradeForm.removeTag', { tag: strategyLabel(item, t) })}>
                <Icon name="close" size={14} />
              </button>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
