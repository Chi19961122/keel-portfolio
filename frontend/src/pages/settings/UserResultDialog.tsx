import { ActionButton } from '@/components/Icon/ActionButton';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal/Modal';
import styles from './UserManagementSection.module.css';

export type UserResult = { kind: 'reset' | 'add'; email: string; password: string }
  | { kind: 'link'; email: string; url: string; expiresAt: string };

/** 回應只在本次對話框中保留，不能出現在列表、提示訊息或可持久化狀態中。 */
export function UserResultDialog({ result, onClose }: { result: UserResult; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const field = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const link = result.kind === 'link';
  const value = link ? result.url : result.password;
  const expires = link ? Date.parse(result.expiresAt) : null;
  const [expired, setExpired] = useState(() => expires != null && expires <= Date.now());

  useEffect(() => {
    if (expires == null || expired) return;
    const ms = expires - Date.now();
    if (ms > 2_147_483_647) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(ms, 0));
    return () => window.clearTimeout(timer);
  }, [expires, expired]);

  const copy = async () => {
    if (expires != null && expires <= Date.now()) {
      setExpired(true);
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      setCopyState('copied');
    } catch {
      setCopyState('manual');
      field.current?.focus();
      field.current?.select();
    }
  };
  const label = t(link ? 'settings.linkLabel' : 'settings.tempLabel');
  return (
    <Modal open onClose={onClose} title={label} subtitle={<span className={styles.wrap}>{result.email}</span>}>
      <div className={styles.form}>
        {result.kind === 'reset' && <div className={styles.note}>{t('settings.sessionsSignedOut')}</div>}
        {expires != null && (
          <div className={styles.note}>{t('settings.linkExpires', { date: new Date(expires).toLocaleString(i18n.language) })}</div>
        )}
        {expired ? <div role="alert" className={styles.warning}>{t('settings.linkExpired')}</div> : (
          <>
            <input type={link || show ? 'text' : 'password'} autoComplete="off" ref={field} readOnly
              aria-label={label} className={styles.secret} value={value} onFocus={(e) => e.target.select()} />
            <div className={styles.note}>{t('settings.shareOnce')}</div>
            <div className={styles.actions}>
              {!link && (
                <ActionButton icon={show ? 'eyeOff' : 'eye'} label={t(show ? 'login.hide' : 'login.show')}
                  aria-pressed={show} onClick={() => setShow(!show)} />
              )}
              <ActionButton icon={copyState === 'copied' ? 'check' : 'copy'} tone="primary"
                label={t(link ? 'settings.copyLink' : 'settings.copyPassword')} onClick={() => void copy()} />
            </div>
            {copyState !== 'idle' && <div role="status" className={styles.note}>
              {t(copyState === 'copied' ? 'settings.copied' : 'settings.copyManually')}
            </div>}
          </>
        )}
      </div>
    </Modal>
  );
}
