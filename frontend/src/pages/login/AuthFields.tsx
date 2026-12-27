import { PORTFOLIO } from '@/lib/apiConfig';
import { SolSculpture } from '@/components/SolDial/SolPaper';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ThemeSwitch } from '@/components/Topbar/ThemeSwitch';
import { Icon } from '@/components/Icon/Icon';
import { BrandLogo } from '@/components/BrandLogo/BrandLogo';
import { useUiStore } from '@/store/uiStore';
import styles from './LoginCard.module.css';

interface FormProps {
  title: string;
  onSubmit?: () => Promise<void>;
  busy?: boolean;
  children: ReactNode;
}

/** 原生表單統一處理鍵盤送出，避免在單一欄位攔截中文輸入法的 Enter。 */
export function AuthForm({ title, onSubmit, busy, children }: FormProps) {
  const titleId = useId();
  const lang = useUiStore((s) => s.lang);
  const toggleLang = useUiStore((s) => s.toggleLang);
  const { t } = useTranslation();
  return (
    <main className={styles.overlay}>
      <div className={styles.art}>
        <SolSculpture className={styles.view} />
        <BrandLogo vertical />
      </div>
      <form
        className={styles.card}
        data-portfolio={PORTFOLIO || undefined}
        aria-labelledby={titleId}
        aria-busy={busy}
        method="post"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && onSubmit) void onSubmit();
        }}
      >
        <div className={styles.head}>
          <h1 id={titleId} className={styles.heading}>{title}</h1>
          <div className={styles.appearance}>
            <button className={styles.language} type="button" lang={lang === 'en' ? 'zh-Hant' : 'en'}
              onClick={toggleLang} aria-label={t('login.switchLanguage')}>
              {PORTFOLIO ? <span className={styles.languageName}>{t('portfolio.switchLanguage')}</span> : <Icon name="globe" size={21} />}
            </button>
            <ThemeSwitch className={styles.language} />
          </div>
        </div>
        {children}
      </form>
    </main>
  );
}

/** 狀態和錯誤共用兩行，不因檢查結果推移送出鍵，文字放大後仍能自然換行。 */
export function AuthFeedback({ error, notice }: { error?: string | null; notice?: string | null }) {
  return (
    <div className={styles.feedback}>
      {error ? <div role="alert" className={styles.error}>{error}</div> :
        notice ? <div role="status" className={styles.notice}>{notice}</div> : null}
    </div>
  );
}

/** 返回與送出共用一排。在小螢幕從鍵盤回來時，兩個動作都在視野內。 */
export function AuthActions({ back, busy, children }: { back: () => void; busy: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className={styles.authLinks}>
      {children}
      <button type="button" className={styles.linkBtn} onClick={back} disabled={busy} aria-label={t('login.backToLogin')}>
        <Icon name="arrowLeft" size={22} />
      </button>
    </div>
  );
}
