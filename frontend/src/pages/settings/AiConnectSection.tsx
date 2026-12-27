import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { Modal } from '@/components/Modal/Modal';
import { LoadNotice } from '@/components/QueryState/QueryState';
import { AuthField } from '@/features/auth/AuthField';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import {
  useApiTokens, useCreateApiToken, useRevokeApiToken, type ApiToken, type CreatedApiToken,
} from '@/features/settings/useApiTokens';
import { useOAuthGrants, useRevokeOAuthGrant, type OAuthGrant } from '@/features/settings/useOAuthGrants';
import { API_BASE_URL } from '@/lib/apiConfig';
import { ApiConflictError } from '@/lib/apiError';
import { loadIssue } from '@/lib/loadIssue';
import { claudeCodeCommand, mcpEndpointUrl } from '@/lib/mcpEndpoint';
import styles from './AiConnectSection.module.css';

const NAME_MAX = 64;

/**
 * AI 連線：建立與撤銷給 MCP 用的個人存取金鑰，並列出以 OAuth 連上的應用程式（claude.ai 連接器等）可中斷。
 * 手機與桌面共用，只在 API 模式掛載。
 * 金鑰明文只放在建立後的對話框狀態裡，關閉即丟棄，不進清單、快取或任何持久化狀態。
 */
export function AiConnectSection() {
  const { t, i18n } = useTranslation();
  const demo = useIsDemoAccount();
  const tokens = useApiTokens(true);
  const create = useCreateApiToken(t('settings.aiLimit'));
  const revoke = useRevokeApiToken();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedApiToken | null>(null);
  const [revoking, setRevoking] = useState<ApiToken | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const endpoint = mcpEndpointUrl(API_BASE_URL);
  const issue = loadIssue({ [t('settings.aiTokensLabel')]: tokens });
  const trimmed = name.trim();
  const tooLong = trimmed.length > NAME_MAX;
  const date = (value: string) => new Date(value).toLocaleString(i18n.language);

  const submit = async () => {
    if (!trimmed || tooLong || create.isPending) return;
    setError(null);
    try {
      setCreated(await create.mutateAsync(trimmed));
      setName('');
    } catch (err) {
      setError(err instanceof ApiConflictError ? err.message : t('settings.aiCreateFailed'));
    }
  };

  const confirmRevoke = async () => {
    if (!revoking) return;
    setRevokeError(null);
    try {
      await revoke.mutateAsync(revoking.id);
      setRevoking(null);
    } catch {
      setRevokeError(t('settings.aiRevokeFailed'));
    }
  };

  return (
    <div className={styles.section}>
      <p className={styles.note}>{t('settings.aiIntro')}</p>
      {endpoint && (
        <div className={styles.endpoint}>
          <span className={styles.label}>{t('settings.aiEndpoint')}</span>
          <CopyField value={endpoint} label={t('settings.aiEndpoint')} copyLabel={t('settings.aiCopyEndpoint')} />
        </div>
      )}

      {demo ? (
        <div role="status" className={styles.note}>{t('shell.demoShort')}</div>
      ) : (
        <form className={styles.create} noValidate aria-busy={create.isPending}
          onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <AuthField type="text" name="apiTokenName" autoComplete="off" label={t('settings.aiTokenName')}
            placeholder={t('settings.aiTokenNamePlaceholder')} value={name} disabled={create.isPending}
            onChange={(value) => { setName(value); setError(null); }}
            error={tooLong ? t('settings.aiTokenNameTooLong') : error ?? undefined} />
          <ActionButton type="submit" icon="key" tone="primary" label={t('settings.aiCreate')}
            disabled={!trimmed || tooLong || create.isPending} />
        </form>
      )}

      {issue && <LoadNotice issue={issue} />}
      {!issue && tokens.data && (
        tokens.data.length === 0 ? (
          <div role="status" className={styles.note}>{t('settings.aiNoTokens')}</div>
        ) : (
          <ul className={styles.tokens} aria-label={t('settings.aiTokensLabel')}>
            {tokens.data.map((token) => (
              <li key={token.id} className={styles.tokenRow}>
                <div className={styles.identity}>
                  <strong>{token.name}</strong>
                  <span className="mono">{token.tokenPrefix}…</span>
                  <div>
                    {t('settings.aiCreatedAt', { date: date(token.createdAt) })}
                    {' · '}
                    {token.lastUsedAt ? t('settings.aiLastUsed', { date: date(token.lastUsedAt) }) : t('settings.aiNeverUsed')}
                  </div>
                </div>
                {!demo && (
                  <ActionButton icon="trash" tone="danger" label={t('settings.aiRevoke')} aria-haspopup="dialog"
                    onClick={() => { setRevokeError(null); setRevoking(token); }} />
                )}
              </li>
            ))}
          </ul>
        )
      )}
      <p className={styles.note}>{t('settings.aiPhoneHowTo')}</p>
      <ConnectedApps demo={demo} />

      {created && endpoint && (
        <Modal open onClose={() => setCreated(null)} title={t('settings.aiNewTitle')}
          subtitle={<span className={styles.wrap}>{created.name}</span>}>
          <div className={styles.form}>
            <div role="alert" className={styles.warning}>{t('settings.aiNewNote')}</div>
            <span className={styles.label}>{t('settings.aiTokenLabel')}</span>
            <CopyField value={created.token} label={t('settings.aiTokenLabel')} copyLabel={t('settings.aiCopyToken')} />
            <span className={styles.label}>{t('settings.aiCommandLabel')}</span>
            <CopyField value={claudeCodeCommand(endpoint, created.token)} label={t('settings.aiCommandLabel')}
              copyLabel={t('settings.aiCopyCommand')} multiline />
          </div>
        </Modal>
      )}
      <ConfirmDialog
        open={!!revoking}
        title={t('settings.aiRevokeTitle')}
        message={t('settings.aiRevokeMessage', { name: revoking?.name ?? '' })}
        confirmLabel={t('settings.aiRevoke')}
        confirmIcon="trash"
        busy={revoke.isPending}
        error={revokeError}
        onConfirm={() => void confirmRevoke()}
        onCancel={() => setRevoking(null)}
      />
    </div>
  );
}

/** 唯讀欄位＋複製；剪貼簿被擋時改為選取文字讓使用者手動複製。 */
function CopyField({ value, label, copyLabel, multiline = false }: {
  value: string;
  label: string;
  copyLabel: string;
  multiline?: boolean;
}) {
  const { t } = useTranslation();
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      setState('manual');
      field.current?.focus();
      field.current?.select();
    }
  };
  const shared = {
    ref: field, readOnly: true, 'aria-label': label, value, className: styles.secret,
    onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => e.target.select(),
  };
  return (
    <div className={styles.copyField}>
      <div className={styles.copyRow}>
        {multiline ? <textarea rows={5} spellCheck={false} {...shared} /> : <input type="text" autoComplete="off" {...shared} />}
        <ActionButton icon={state === 'copied' ? 'check' : 'copy'} label={copyLabel} onClick={() => void copy()} />
      </div>
      {state !== 'idle' && (
        <div role="status" className={styles.note}>
          {t(state === 'copied' ? 'settings.copied' : 'settings.copyManually')}
        </div>
      )}
    </div>
  );
}

/** 以 OAuth 連上的應用程式：名稱、主機、權限、連線與最後使用時間，可逐一中斷。 */
function ConnectedApps({ demo }: { demo: boolean }) {
  const { t, i18n } = useTranslation();
  const grants = useOAuthGrants(true);
  const revoke = useRevokeOAuthGrant();
  const [revoking, setRevoking] = useState<OAuthGrant | null>(null);
  const [error, setError] = useState<string | null>(null);
  const issue = loadIssue({ [t('settings.aiGrantsLabel')]: grants });
  const date = (value: string) => new Date(value).toLocaleString(i18n.language);

  const confirm = async () => {
    if (!revoking) return;
    setError(null);
    try {
      await revoke.mutateAsync(revoking.id);
      setRevoking(null);
    } catch {
      setError(t('settings.aiDisconnectFailed'));
    }
  };

  return (
    <>
      <span className={styles.label}>{t('settings.aiGrantsTitle')}</span>
      {issue && <LoadNotice issue={issue} />}
      {!issue && grants.data && (
        grants.data.length === 0 ? (
          <div role="status" className={styles.note}>{t('settings.aiNoGrants')}</div>
        ) : (
          <ul className={styles.tokens} aria-label={t('settings.aiGrantsLabel')}>
            {grants.data.map((grant) => (
              <li key={grant.id} className={styles.tokenRow}>
                <div className={styles.identity}>
                  <strong>{grant.clientName}</strong>
                  <span>{grant.clientHost}</span>
                  <div>
                    {t(grant.scopes.includes('keel:write') ? 'settings.aiGrantScopeWrite' : 'settings.aiGrantScopeRead')}
                    {' · '}
                    {t('settings.aiConnectedAt', { date: date(grant.createdAt) })}
                    {' · '}
                    {grant.lastUsedAt ? t('settings.aiLastUsed', { date: date(grant.lastUsedAt) }) : t('settings.aiNeverUsed')}
                  </div>
                </div>
                {!demo && (
                  <ActionButton icon="signOut" tone="danger" label={t('settings.aiDisconnect')} aria-haspopup="dialog"
                    onClick={() => { setError(null); setRevoking(grant); }} />
                )}
              </li>
            ))}
          </ul>
        )
      )}
      <ConfirmDialog
        open={!!revoking}
        title={t('settings.aiDisconnectTitle', { name: revoking?.clientName ?? '' })}
        message={t('settings.aiDisconnectMessage', { name: revoking?.clientName ?? '', host: revoking?.clientHost ?? '' })}
        confirmLabel={t('settings.aiDisconnect')}
        confirmIcon="signOut"
        busy={revoke.isPending}
        error={error}
        onConfirm={() => void confirm()}
        onCancel={() => setRevoking(null)}
      />
    </>
  );
}
