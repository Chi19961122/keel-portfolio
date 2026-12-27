import { ActionButton } from '@/components/Icon/ActionButton';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthField } from '@/features/auth/AuthField';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { emailIssue, nameIssue, newPasswordIssue } from '@/lib/authValidation';
import { ApiStatusError } from '@/lib/apiError';
import { useAuthStore } from '@/store/authStore';
import {
  useAccountWriteState,
  useUpdateProfile,
  useChangePassword,
} from '@/features/users/useUsers';
import styles from './AccountSecuritySections.module.css';

/** 個人檔案：使用者自行修改顯示名稱與電子郵件（mock 與 API 模式皆可用）。 */
export function ProfileSection({ bare = false }: { bare?: boolean }) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const update = useUpdateProfile();
  const demo = useIsDemoAccount();
  const { busy, offline } = useAccountWriteState();
  const base = { name: user?.name ?? '', email: user?.email ?? '' };
  const [draft, setDraft] = useState<{ original: typeof base; fields: typeof base } | null>(null);
  const [status, setStatus] = useState<'idle' | 'ok' | 'conflict' | 'forbidden' | 'rateLimited' | 'error'>('idle');
  const { name, email } = draft?.fields ?? base;
  const dirty = name.trim() !== base.name || email.trim() !== base.email;
  const stale = draft && (draft.original.name !== base.name || draft.original.email !== base.email);
  const invalidName = nameIssue(name);
  const invalidEmail = emailIssue(email);
  const canSave = !demo && !offline && !busy && !stale && dirty && !invalidName && !invalidEmail;

  const edit = (fields: typeof base) => {
    const original = draft?.original ?? base;
    setDraft(fields.name === original.name && fields.email === original.email ? null : { original, fields });
    setStatus('idle');
  };

  const save = async () => {
    if (!canSave) return;
    setStatus('idle');
    try {
      const result = await update.mutateAsync({ name, email });
      if (result === 'ok') setDraft(null);
      setStatus(result);
    } catch {
      setStatus('error');
    } finally {
      update.reset();
    }
  };

  return (
    <form method="post" noValidate className={bare ? styles.bare : styles.card} aria-label={t('settings.profileTitle')}
      aria-busy={update.isPending} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className={styles.row2}>
        <AuthField name="displayName" autoComplete="name" type="text" label={t('settings.profileName')}
          value={name} disabled={demo || busy} onChange={(value) => edit({ name: value, email })}
          error={invalidName ? t(invalidName) : undefined} />
        <AuthField name="email" autoComplete="username" type="email" label={t('settings.profileEmail')}
          value={email} disabled={demo || busy} onChange={(value) => edit({ name, email: value })}
          error={invalidEmail ? t(invalidEmail) : status === 'conflict' ? t('settings.emailExists') : undefined} />
      </div>
      {stale && !busy && (
        <div role="alert" className={styles.err}>
          {t('settings.profileChanged')}{' '}
          <ActionButton icon="retry" label={t('settings.loadLatest')}
            onClick={() => { setDraft(null); setStatus('idle'); }} />
        </div>
      )}
      <div className={styles.actionRow}>
        <div>
          {(demo || offline) && <div role="status" className={styles.subtitle}>
            {t(demo ? 'settings.accountReadOnly' : 'settings.offlineWrite')}
          </div>}
          {status === 'ok' && <div role="status" className={styles.ok}>{t('settings.profileSaved')}</div>}
          {status === 'forbidden' && <div role="alert" className={styles.err}>{t('settings.accountReadOnly')}</div>}
          {status === 'rateLimited' && <div role="alert" className={styles.err}>{t('login.rateLimited')}</div>}
          {status === 'error' && <div role="alert" className={styles.err}>{t('common.saveFailed')}</div>}
        </div>
        <ActionButton icon="check" type="submit" tone="primary" className={styles.submit} busy={update.isPending}
          label={t('settings.saveProfile')} disabled={!canSave} />
      </div>
    </form>
  );
}

/** 變更自己的密碼（所有登入使用者）。 */
export function ChangePasswordSection({ withProfile = false }: { withProfile?: boolean }) {
  const { t } = useTranslation();
  const change = useChangePassword();
  const demo = useIsDemoAccount();
  const { busy, offline } = useAccountWriteState();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [status, setStatus] = useState<'idle' | 'ok' | 'incorrect' | 'demo' | 'limited' | 'uncertain'>('idle');
  const invalidNew = newPasswordIssue(next);
  const canSave = !demo && !offline && !busy && !!current.trim() && !invalidNew;

  const submit = async () => {
    if (!canSave) return;
    setStatus('idle');
    try {
      const result = await change.mutateAsync({ currentPassword: current, newPassword: next });
      if (result === 'ok') {
        setCurrent('');
        setNext('');
        setStatus('ok');
      } else setStatus(result === 'incorrect' ? 'incorrect' : 'uncertain');
    } catch (error) {
      const code = error instanceof ApiStatusError ? error.status : null;
      setStatus(code === 403 ? 'demo' : code === 429 ? 'limited' : 'uncertain');
    } finally {
      change.reset();
    }
  };

  return (
    <form method="post" noValidate className={withProfile ? styles.bare : styles.card} aria-label={t('settings.passwordTitle')}
      aria-busy={change.isPending} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className={styles.row2}>
        <AuthField type="password" name="currentPassword" autoComplete="current-password" label={t('settings.currentPassword')}
          placeholder={demo ? '' : undefined} disabled={demo || busy} value={current} onChange={(v) => { setCurrent(v); setStatus('idle'); }}
          error={status === 'incorrect' ? t('settings.passwordError')
            : current && !current.trim() ? t('login.passwordRequired') : undefined} />
        <AuthField type="password" name="newPassword" autoComplete="new-password" label={t('settings.newPassword')}
          placeholder={demo ? '' : undefined} disabled={demo || busy} value={next} onChange={(v) => { setNext(v); setStatus('idle'); }}
          error={next && invalidNew ? t(invalidNew) : undefined} />
      </div>
      <div className={styles.actionRow}>
        <div>
          {!withProfile && (demo || offline) && <div role="status" className={styles.subtitle}>
            {t(demo ? 'settings.accountReadOnly' : 'settings.offlineWrite')}
          </div>}
          {status === 'ok' && <div role="status" className={styles.ok}>{t('settings.passwordChanged')}</div>}
          {status === 'demo' && <div role="alert" className={styles.err}>{t('settings.accountReadOnly')}</div>}
          {status === 'limited' && <div role="alert" className={styles.err}>{t('login.rateLimited')}</div>}
          {status === 'uncertain' && <div role="alert" className={styles.err}>{t('settings.passwordUnconfirmed')}</div>}
        </div>
        <ActionButton icon="check" type="submit" tone="primary" className={styles.submit} busy={change.isPending}
          label={t('settings.changePassword')} disabled={!canSave} />
      </div>
    </form>
  );
}
