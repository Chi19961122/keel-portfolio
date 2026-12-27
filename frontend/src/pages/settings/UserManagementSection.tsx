import { ActionButton } from '@/components/Icon/ActionButton';
import { SearchField } from '@/components/SearchField/SearchField';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LoadNotice } from '@/components/QueryState/QueryState';
import { useAccountOffline, useResetRequests, useUsers } from '@/features/users/useUsers';
import { loadIssue } from '@/lib/loadIssue';
import { UserActionDialog, type UserAction } from './UserActionDialog';
import { UserResultDialog, type UserResult } from './UserResultDialog';
import styles from './UserManagementSection.module.css';

/** 手機和桌面共用。只有 Settings 的 API 管理員入口會掛載此區。 */
export function UserManagementSection() {
  const { t, i18n } = useTranslation();
  const users = useUsers(true);
  const requests = useResetRequests(true);
  const offline = useAccountOffline();
  const [query, setQuery] = useState('');
  const [pendingOnly, setPendingOnly] = useState(false);
  const [action, setAction] = useState<UserAction | null>(null);
  const [result, setResult] = useState<UserResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const userIssue = loadIssue({ [t('settings.usersTitle')]: users });
  const requestIssue = loadIssue({ [t('settings.resetRequestsLabel')]: requests });
  const pending = new Map((requestIssue ? [] : requests.data ?? []).map((r) => [r.userId, r]));
  const term = query.trim().toLowerCase();
  const shown = (userIssue ? [] : users.data ?? []).filter((u) =>
    (!pendingOnly || pending.has(u.id)) && (!term || [u.name, u.email].some((s) => s.toLowerCase().includes(term))));
  const unavailable = offline || !!userIssue;
  const start = (selection: UserAction) => {
    setNotice(null);
    setAction(selection);
  };

  const target = action?.user;
  const latest = target && users.data?.find((u) => u.id === target.id);
  const stale = target && users.data && (!latest || latest.email !== target.email ||
    latest.name !== target.name || latest.isAdmin !== target.isAdmin);
  const blocked = offline ? 'settings.offlineWrite' : userIssue ? 'settings.verifyUser' : stale ? 'settings.userStale' : null;

  return (
    <div className={styles.section}>
      {userIssue && <LoadNotice issue={userIssue} />}
      {requestIssue && <LoadNotice issue={requestIssue} />}
      {offline && !userIssue && <div role="status" className={styles.note}>{t('settings.offlineWrite')}</div>}
      <div className={styles.toolbar}>
        <SearchField label={t('settings.findUser')} placeholder={t('settings.findUser')} maxLength={320}
          value={query} onChange={setQuery} />
        <ActionButton icon="personAdd" label={t('settings.addUser')} tone="primary" aria-haspopup="dialog"
          onClick={() => start({ kind: 'add' })} disabled={unavailable} />
      </div>
      <label className={styles.check}>
        <input type="checkbox" data-check checked={pendingOnly} disabled={!!requestIssue && !pendingOnly}
          onChange={(e) => setPendingOnly(e.target.checked)} />
        {t('settings.resetRequestsLabel')}
        {!requestIssue && <span className="mono">{pending.size}</span>}
      </label>
      {notice && <div className={styles.note} role="status">{t(notice)}</div>}
      {!shown.length && !userIssue && !(pendingOnly && requestIssue) && (
        <div className={styles.note} role="status">{t('settings.noUsersFound')}</div>
      )}
      <ul className={styles.users} aria-label={t('settings.usersTitle')}>
        {shown.map((user) => {
          const request = pending.get(user.id);
          return (
            <li key={user.id} className={styles.userRow}>
              <div className={styles.identity}>
                <strong>{user.name}</strong>
                {user.isAdmin && <span className={styles.badge}>{t('settings.admin')}</span>}
                <div>{user.email}</div>
                {request && (
                  <div className={styles.request}>
                    <strong>{t('settings.resetRequested')}</strong>{' '}
                    <time dateTime={request.requestedAt}>
                      {new Date(request.requestedAt).toLocaleString(i18n.language)}
                    </time>
                  </div>
                )}
              </div>
              <div className={styles.actions} role="group" aria-label={user.email}>
                <ActionButton icon="pencil" label={t('common.edit')} aria-haspopup="dialog"
                  onClick={() => start({ kind: 'edit', user })} disabled={unavailable} />
                <ActionButton icon="link" label={t('settings.generateResetLink')} aria-haspopup="dialog"
                  onClick={() => start({ kind: 'link', user })} disabled={unavailable} />
                {!user.isAdmin && (
                  <ActionButton icon="key" label={t('settings.resetPassword')} aria-haspopup="dialog"
                    onClick={() => start({ kind: 'reset', user })} disabled={unavailable} />
                )}
                <ActionButton icon="trash" tone="danger" label={t('common.delete')} aria-haspopup="dialog"
                  onClick={() => start({ kind: 'delete', user })} disabled={unavailable} />
              </div>
            </li>
          );
        })}
      </ul>
      {action && (
        <UserActionDialog action={action} blocked={blocked} onClose={() => setAction(null)}
          onComplete={(value) => {
            setAction(null);
            if (typeof value === 'string') setNotice(value);
            else setResult(value);
          }} />
      )}
      {result && <UserResultDialog result={result} onClose={() => setResult(null)} />}
    </div>
  );
}
