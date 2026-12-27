import { useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import styles from './SearchField.module.css';

interface Props {
  label: string;
  placeholder?: string;
  inputRef?: RefObject<HTMLInputElement>;
  description?: string;
  value: string;
  maxLength?: number | null;
  onChange: (value: string) => void;
}

export function SearchField({ label, inputRef, placeholder, description, value, maxLength = 100, onChange }: Props) {
  const { t } = useTranslation();
  const localRef = useRef<HTMLInputElement>(null);
  const input = inputRef ?? localRef;
  return (
    <div className={styles.field}>
      <Icon name="search" hint={label} />
      <input ref={input} type="search" aria-label={label} aria-description={description}
        autoComplete="off" spellCheck={false} placeholder={placeholder} maxLength={maxLength ?? undefined}
        value={value} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.stopPropagation();
            onChange('');
          }
        }}
      />
      {value && (
        <button type="button" aria-label={t('common.clearSearch')}
          onClick={() => {
            onChange('');
            input.current?.focus();
          }}>
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}
