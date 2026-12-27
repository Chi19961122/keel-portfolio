import { Icon } from '@/components/Icon/Icon';
import { useEffect, useId, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './AuthField.module.css';

interface FieldProps {
  type: 'email' | 'text' | 'password';
  label: string;
  name: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
}

export function AuthField({
  type, label, name, autoComplete, value, onChange, inputRef, placeholder, error, disabled,
}: FieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const [visible, setVisible] = useState(false);
  const password = type === 'password';
  useEffect(() => { if (!value) setVisible(false); }, [value]);
  return (
    <div className={styles.field}>
      <div className={styles.caption}>
        <label className={styles.label} htmlFor={id}>{label}</label>
        {error && <span id={`${id}-error`} role="alert" className={styles.fieldError}>{error}</span>}
      </div>
      <div className={styles.control}>
        <input
          id={id}
          ref={inputRef}
          className={styles.input}
          name={name}
          autoComplete={autoComplete}
          autoCapitalize={type === 'email' ? 'none' : undefined}
          spellCheck={type === 'text'}
          type={password && visible ? 'text' : type}
          required
          disabled={disabled}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          placeholder={placeholder ?? (type === 'text' ? undefined : t(password ? 'login.passwordPlaceholder' : 'login.emailPlaceholder'))}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        {password && (!disabled || value) && (
          <button
            type="button"
            className={styles.reveal}
            disabled={disabled}
            aria-controls={id}
            aria-label={t(visible ? 'login.hideField' : 'login.showField', { field: label })}
            onClick={() => setVisible((current) => !current)}
          >
            <Icon name={visible ? 'eyeOff' : 'eye'} size={20} />
          </button>
        )}
      </div>
    </div>
  );
}
