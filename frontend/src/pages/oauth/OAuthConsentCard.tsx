import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { useOAuthDecision, useOAuthPreview, type OAuthPreview } from '@/features/oauth/useOAuthConsent';
import { useAuthStore } from '@/store/authStore';
import type { OAuthRequest } from '@/lib/oauthRequest';
import { AuthFeedback, AuthForm } from '@/pages/login/AuthFields';
import loginStyles from '@/pages/login/LoginCard.module.css';
import styles from './OAuthConsentCard.module.css';

const SCOPE_ICONS: Record<string, IconName> = { 'keel:read': 'eye', 'keel:write': 'pencil' };

/** 後端錯誤碼 → 給人看的說明（後端的 error_description 只有中文，畫面依語系另外翻）。 */
function errorKey(error: string | null): string {
  switch (error) {
    case 'invalid_client': return 'oauth.errorClient';
    case 'temporarily_unavailable': return 'oauth.errorUnavailable';
    default: return 'oauth.errorRequest';
  }
}

/** 導向回呼網址。抽出來讓測試可以替換。 */
export const navigateTo = { assign: (url: string) => window.location.assign(url) };

/**
 * MCP OAuth 同意頁：Claude 把瀏覽器帶到 `/oauth/authorize?...`，登入後在這裡確認。
 * 顯示應用程式名稱、權限與完成後回到的主機（規格要求明確顯示回呼主機）；按「允許」才發授權碼。
 * 請求參數只在元件 props 與記憶體，不寫入任何儲存區。
 */
export function OAuthConsentCard({ request, onExit }: { request: OAuthRequest; onExit: () => void }) {
  const { t } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const preview = useOAuthPreview(request);
  const decide = useOAuthDecision(request);
  const [outcome, setOutcome] = useState<'demo' | 'network' | 'redirecting' | null>(null);
  const [invalid, setInvalid] = useState<OAuthPreview | null>(null);
  const shown = invalid ?? preview.data;
  const busy = decide.isPending || outcome === 'redirecting';

  const submit = async (decision: 'approve' | 'deny') => {
    if (busy) return;
    setOutcome(null);
    try {
      const result = await decide.mutateAsync(decision);
      if (result.kind === 'redirect') {
        setOutcome('redirecting');
        navigateTo.assign(result.url);
      } else if (result.kind === 'demo') {
        setOutcome('demo');
      } else {
        setInvalid(result.preview);
      }
    } catch {
      setOutcome('network');
    }
  };

  if (preview.isPending) {
    return (
      <AuthForm title={t('oauth.titleGeneric')} busy>
        <div role="status" className={loginStyles.subtitle}>{t('oauth.checking')}</div>
      </AuthForm>
    );
  }

  if (!shown) {
    return (
      <AuthForm title={t('oauth.titleGeneric')}>
        <AuthFeedback error={t('oauth.network')} />
        <ExitRow onExit={onExit} />
      </AuthForm>
    );
  }

  if (!shown.isValid) {
    const back = shown.errorRedirectUrl;
    return (
      <AuthForm title={t('oauth.invalidTitle')}>
        <div role="alert" className={loginStyles.subtitle}>{t(errorKey(shown.error))}</div>
        <div className={styles.actions}>
          {back ? (
            <button type="button" className={styles.textButton} onClick={() => navigateTo.assign(back)}>
              {t('oauth.backToApp')}
            </button>
          ) : (
            <button type="button" className={styles.textButton} onClick={onExit}>{t('oauth.backToKeel')}</button>
          )}
        </div>
      </AuthForm>
    );
  }

  const client = shown.clientName;
  return (
    <AuthForm title={t('oauth.title', { client })} onSubmit={() => submit('approve')} busy={busy}>
      <div className={loginStyles.subtitle}>
        {t('oauth.subtitle', { client, host: shown.clientHost })}
        {user?.email && <div>{t('oauth.signedInAs', { email: user.email })}</div>}
      </div>
      <ul className={styles.scopes} aria-label={t('oauth.scopesLabel')}>
        {shown.scopes.map((scope) => (
          <li key={scope}>
            <Icon name={SCOPE_ICONS[scope] ?? 'shield'} size={20} />
            <span>{t(`oauth.scope.${scope === 'keel:write' ? 'write' : 'read'}`)}</span>
          </li>
        ))}
      </ul>
      <div className={shown.isLoopbackRedirect ? styles.warning : styles.note}>
        {shown.isLoopbackRedirect
          ? t('oauth.returnLoopback', { host: shown.redirectHost })
          : t('oauth.returnTo', { host: shown.redirectHost })}
      </div>
      <AuthFeedback
        error={outcome === 'demo' ? t('oauth.demo') : outcome === 'network' ? t('oauth.network') : null}
        notice={outcome === 'redirecting' ? t('oauth.redirecting', { client }) : null}
      />
      <div className={loginStyles.authLinks}>
        <button type="submit" className={loginStyles.submit} disabled={busy} aria-label={t('oauth.allow', { client })}>
          <Icon name={busy ? 'spinner' : 'check'} size={22} />
        </button>
        <button type="button" className={loginStyles.linkBtn} disabled={busy}
          onClick={() => void submit('deny')} aria-label={t('oauth.deny')}>
          <Icon name="close" size={22} />
        </button>
      </div>
      <div className={styles.legend} aria-hidden="true">
        <span>{t('oauth.deny')}</span>
        <span>{t('oauth.allowShort')}</span>
        <span />
      </div>
    </AuthForm>
  );
}

function ExitRow({ onExit }: { onExit: () => void }) {
  const { t } = useTranslation();
  return (
    <div className={styles.actions}>
      <button type="button" className={styles.textButton} onClick={onExit}>{t('oauth.backToKeel')}</button>
    </div>
  );
}
