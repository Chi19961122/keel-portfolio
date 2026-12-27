import { Icon } from '@/components/Icon/Icon';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useResetPassword } from '@/features/auth/usePasswordReset';
import { ApiStatusError } from '@/lib/apiError';
import { AuthActions, AuthFeedback, AuthForm } from './AuthFields';
import { AuthField } from '@/features/auth/AuthField';
import { newPasswordIssue } from '@/lib/authValidation';
import styles from './LoginCard.module.css';

/**
 * 重設密碼畫面：由網址 query 的 resetToken 帶入（<app>/?resetToken=<token>）。
 * token 僅以 prop 傳入、存在元件 state，不寫入任何儲存區、不進 log。
 * 成功後立即以 history.replaceState 從網址移除 token（避免殘留於位址列／瀏覽紀錄），
 * 顯示「密碼已更新，請重新登入」，再由使用者返回登入（onExit 清 state）。
 */
export function ResetPasswordCard({ token, onExit }: { token: string; onExit: () => void }) {
  const { t } = useTranslation();
  const reset = useResetPassword();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const passwordError = newPasswordIssue(password);
  const mismatch = confirm.length > 0 && password !== confirm;
  const canSubmit =
    !passwordError && password === confirm && reset.isPending === false;

  const submit = async () => {
    if (!canSubmit) return;
    setError(null);
    try {
      const ok = await reset.mutateAsync({ token, newPassword: password });
      if (!ok) {
        setError('reset.error');
        return;
      }
      // 成功時清掉一次性參數，返回登入前也不在頁面保留密碼。
      window.history.replaceState(null, '', window.location.pathname);
      setPassword('');
      setConfirm('');
      setDone(true);
    } catch (reason) {
      if (reason instanceof ApiStatusError) {
        setError(reason.status === 429 ? 'login.rateLimited' : 'reset.unavailable');
      } else setError('login.network');
    }
  };

  return (
    <AuthForm title={t('reset.title')} onSubmit={done ? undefined : submit} busy={reset.isPending}>
      {done ? (
        <>
          <div role="status" className={styles.success}>{t('reset.success')}</div>
          <button type="button" className={styles.submit} onClick={onExit} aria-label={t('reset.toLogin')}>
            <Icon name="arrowRight" size={22} />
          </button>
        </>
      ) : (
        <>
          <div className={styles.subtitle}>{t('reset.subtitle')}</div>
          <div className={styles.fields}>
            <AuthField
              type="password" name="newPassword" autoComplete="new-password" label={t('reset.newPassword')}
              disabled={reset.isPending} value={password} onChange={(v) => { setPassword(v); setError(null); }}
              error={password && passwordError ? t(passwordError) : undefined}
            />
            <AuthField
              type="password" name="confirm" autoComplete="new-password" label={t('reset.confirmPassword')}
              disabled={reset.isPending} value={confirm} onChange={(v) => { setConfirm(v); setError(null); }}
              error={mismatch ? t('reset.mismatch') : undefined}
            />
          </div>
          <AuthFeedback error={error && t(error)} />
          <AuthActions back={onExit} busy={reset.isPending}>
            <button type="submit" className={styles.submit} disabled={!canSubmit} aria-label={t(reset.isPending ? 'state.loading' : 'reset.submit')}>
              <Icon name={reset.isPending ? 'spinner' : 'check'} size={22} />
            </button>
          </AuthActions>
        </>
      )}
    </AuthForm>
  );
}
