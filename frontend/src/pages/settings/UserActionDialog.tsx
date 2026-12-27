import { ActionButton } from '@/components/Icon/ActionButton';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { useManualForm } from '@/components/ConfirmDialog/useManualForm';
import { Modal } from '@/components/Modal/Modal';
import { AuthField } from '@/features/auth/AuthField';
import { type AdminUser, useUserMutations } from '@/features/users/useUsers';
import { ApiStatusError } from '@/lib/apiError';
import { emailIssue, nameIssue } from '@/lib/authValidation';
import type { UserResult } from './UserResultDialog';
import styles from './UserManagementSection.module.css';

export type UserAction = { kind: 'add'; user?: never }
  | { kind: 'edit' | 'reset' | 'link' | 'delete'; user: AdminUser };

interface Props {
  action: UserAction;
  blocked: string | null;
  onClose: () => void;
  onComplete: (result: UserResult | string) => void;
}

/** 不把伺服器的原始訊息或暫時資料放進通知。 */
function errorKey(reason: unknown) {
  if (reason instanceof ApiStatusError) {
    if (reason.status === 409) return reason.message === 'lastAdmin' ? 'settings.lastAdmin' : 'settings.emailExists';
    if (reason.status === 403) return 'settings.adminRequired';
    if (reason.status === 404) return 'settings.userMissing';
    if (reason.status === 429) return 'login.rateLimited';
    if (reason.status === 0) return 'settings.offlineWrite';
  }
  return 'settings.adminUnconfirmed';
}

const labels = {
  reset: ['settings.resetPassword', 'settings.resetConfirm', 'settings.resetPassword'],
  delete: ['settings.deleteUserTitle', 'settings.deleteUserConfirm', 'common.delete'],
  link: ['settings.generateResetLink', 'settings.linkConfirm', 'settings.generateResetLink'],
} as const;

export function UserActionDialog({ action, blocked, onClose, onComplete }: Props) {
  const { t } = useTranslation();
  const { resetPassword, generateResetLink, deleteUser, createUser, updateUser } = useUserMutations();
  const [failure, setFailure] = useState<string | null>(null);
  const { user, kind } = action;
  const form = useManualForm(() => ({ name: user?.name ?? '', email: user?.email ?? '', isAdmin: user?.isAdmin ?? false }));
  const busy = [createUser, resetPassword, generateResetLink, updateUser, deleteUser].some((op) => op.isPending);
  const error = blocked ?? failure;

  if (kind === 'reset' || kind === 'link' || kind === 'delete') {
    const [title, message, confirmLabel] = labels[kind];
    const submit = async () => {
      if (busy || blocked) return;
      setFailure(null);
      try {
        if (kind === 'reset') {
          const password = await resetPassword.mutateAsync(user.id);
          onComplete({ kind: 'reset', email: user.email, password });
        } else if (kind === 'link') {
          const { token, expiresAt } = await generateResetLink.mutateAsync(user.id);
          const url = `${window.location.origin}/?resetToken=${encodeURIComponent(token)}`;
          onComplete({ kind: 'link', email: user.email, url, expiresAt });
        } else {
          await deleteUser.mutateAsync(user.id);
          onComplete('settings.userRemoved');
        }
      } catch (reason) {
        setFailure(errorKey(reason));
      }
    };

    return (
      <ConfirmDialog open title={t(title)} message={t(message, { name: user.name })} busy={busy}
        confirmIcon={kind === 'link' ? 'link' : kind === 'reset' ? 'key' : 'trash'}
        confirmDisabled={!!blocked} confirmLabel={t(confirmLabel)} error={error && t(error)}
        details={[
          { label: t('settings.userName'), value: user.name },
          { label: t('settings.userEmail'), value: user.email },
        ]}
        onConfirm={() => void submit()} onCancel={onClose} />
    );
  }

  const { name, email, isAdmin } = form.draft;
  const invalidName = nameIssue(name);
  const invalidEmail = emailIssue(email);
  const emailChanged = user && email.trim().toLowerCase() !== user.email.toLowerCase();
  const changed = !user || emailChanged || name.trim() !== user.name || isAdmin !== user.isAdmin;
  const canSave = !busy && !blocked && !invalidName && !invalidEmail && changed;
  const leave = () => { if (!busy) form.requestExit(onClose); };
  const save = async () => {
    if (!canSave) return;
    setFailure(null);
    const fields = { name: name.trim(), email: email.trim() };
    try {
      if (user) {
        await updateUser.mutateAsync({ ...fields, isAdmin, id: user.id });
        onComplete(emailChanged ? 'settings.sessionsSignedOut' : 'settings.userUpdated');
      } else {
        const created = await createUser.mutateAsync(fields);
        onComplete({ kind: 'add', email: created.user.email, password: created.temporaryPassword });
      }
    } catch (reason) {
      setFailure(errorKey(reason));
    }
  };
  return (
    <>
      <Modal open onClose={leave} title={t(user ? 'settings.editUser' : 'settings.addUser')}
        subtitle={user && <span className={styles.wrap}>{user.email}</span>}>
        <form className={styles.form} method="post" noValidate aria-busy={busy}
          onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <AuthField type="text" name="displayName" autoComplete="off" label={t('settings.userName')}
            value={name} disabled={busy} error={name && invalidName ? t(invalidName) : undefined}
            onChange={(value) => { form.change({ name: value }); setFailure(null); }} />
          <AuthField type="email" name="email" autoComplete="off" label={t('settings.userEmail')}
            value={email} disabled={busy} error={email && invalidEmail ? t(invalidEmail) : undefined}
            onChange={(value) => { form.change({ email: value }); setFailure(null); }} />
          {user && (
            <label className={styles.check}>
              <input type="checkbox" data-check checked={isAdmin} disabled={busy}
                onChange={(e) => { form.change({ isAdmin: e.target.checked }); setFailure(null); }} />
              {t('settings.admin')}
            </label>
          )}
          {emailChanged && <div className={styles.note}>{t('settings.sessionsSignedOut')}</div>}
          {error && <div role="alert" className={styles.warning}>{t(error)}</div>}
          <div className={styles.actions}>
            <ActionButton icon="close" tone="soft" disabled={busy} onClick={leave} label={t('common.cancel')} />
            <ActionButton icon={user ? 'check' : 'personAdd'} type="submit" tone="primary" busy={busy} disabled={!canSave}
              label={t(user ? 'common.save' : 'settings.addUser')} />
          </div>
        </form>
      </Modal>
      {form.confirmation}
    </>
  );
}
