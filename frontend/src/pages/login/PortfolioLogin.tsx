import { PortfolioLinks } from '@/components/PortfolioLinks/PortfolioLinks';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { PUBLIC_DEMO } from '@/features/auth/publicDemo';
import { useAuthStore } from '@/store/authStore';
import { AuthFeedback, AuthForm } from './AuthFields';
import styles from './PortfolioLogin.module.css';

/** 以文字呈現公開帳密，避免密碼管理器自動填入訪客的真實帳密。 */
export function PortfolioLogin() {
  const { t } = useTranslation();
  const login = useAuthStore((s) => s.login);
  const loginError = useAuthStore((s) => s.loginError);
  const sessionNotice = useAuthStore((s) => s.sessionNotice);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await login(PUBLIC_DEMO.email, PUBLIC_DEMO.password, false);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthForm title={t('portfolio.title')} onSubmit={submit} busy={busy}>
      <p className={styles.intro}>{t('portfolio.intro')}</p>
      <div className={styles.details}>
        <div className={styles.label}><Icon name="lock" size={15} />{t('portfolio.access')}</div>
        <dl className={styles.credentials}>
          <div><dt>{t('login.email')}</dt><dd>{PUBLIC_DEMO.email}</dd></div>
          <div><dt>{t('login.password')}</dt><dd>{PUBLIC_DEMO.password}</dd></div>
        </dl>
      </div>
      <button className={styles.open} type="submit" disabled={busy}>
        {t(busy ? 'login.pending' : 'portfolio.open')}
        <Icon name={busy ? 'spinner' : 'arrowRight'} size={21} />
      </button>
      <AuthFeedback
        notice={sessionNotice ? t(sessionNotice === 'changed' ? 'login.sessionChanged' : 'login.sessionExpired') : t('portfolio.notice')}
        error={!busy && loginError ? t(loginError === 'rateLimited' ? 'login.rateLimited'
          : loginError === 'network' ? 'login.network' : 'login.unavailable') : undefined}
      />
      <PortfolioLinks />
    </AuthForm>
  );
}
