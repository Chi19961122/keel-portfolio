import { SingleDatePicker } from '@/components/SingleDatePicker/SingleDatePicker';
import { useEffect, useId, useState } from 'react';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { useTranslation } from 'react-i18next';
import { AccountBadge } from '@/components/AccountBadge/AccountBadge';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { Icon } from '@/components/Icon/Icon';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Modal } from '@/components/Modal/Modal';
import type { useSettingsController } from '@/features/settings/useSettingsController';
import { buildAccountNames } from '@/lib/accountLabel';
import { fmtBalance } from '@/lib/format';
import { parseTradeDecimal } from '@/lib/tradeForm';
import { useUiStore } from '@/store/uiStore';
import type { Account, AccountStage, AccountStatus, Platform } from '@/types/trade';
import styles from './Settings.module.css';

type Controller = ReturnType<typeof useSettingsController>;
type Target =
  | { kind: 'platform'; platform?: Platform }
  | { kind: 'account'; platform: Platform; account?: Account };

interface ManagerProps {
  controller: Controller;
  onEdit?: (open: boolean) => void;
  displayName: (name: string) => string;
}

/** 桌面與手機共用。新增和編輯都先留在表單內，整份送出一次。 */
export function PlatformsManager({ controller, displayName, onEdit }: ManagerProps) {
  const { t } = useTranslation();
  const demo = useIsDemoAccount();
  const platforms = useUiStore((s) => s.platforms);
  const [editing, setEditing] = useState<Target | null>(null);
  const [deleting, setDeleting] = useState<Platform | null>(null);
  useEffect(() => { onEdit?.(!!editing || !!deleting); }, [onEdit, editing, deleting]);
  const [busy, setBusy] = useState(false);
  const labels = buildAccountNames(platforms, displayName);

  const remove = async () => {
    if (demo || !deleting || busy) return;
    setBusy(true);
    if (await controller.removePlatform(deleting.id)) setDeleting(null);
    setBusy(false);
  };

  return (
    <>
      <div className={styles.platformHeading}>
        {onEdit && <h2 className="sr-only">{t('settings.platformsTitle')}</h2>}
        <span className="mono" data-hint={t('settings.platformCount')}><Icon name="building" size={18} /><span className="sr-only">{t('settings.platformCount')}</span>{platforms.length}</span>
        <span className="mono" data-hint={t('settings.accountCount')}><Icon name="wallet" size={18} /><span className="sr-only">{t('settings.accountCount')}</span>{labels.size}</span>
        <ActionButton icon="buildingAdd" tone="primary" size="lg" label={t('settings.addPlatform')}
          onClick={() => setEditing({ kind: 'platform' })} />
      </div>
      <div className={styles.platforms}>
        {platforms.map((platform) => {
          const name = displayName(platform.name);
          const archived = platform.accounts.filter((a) => a.archivedAt);
          const tile = (account: Account) => {
            const size = account.planSize;
            const plan = size && (size % 1000 === 0 ? `${size / 1000}K` : fmtBalance(size, 2));
            return (
              <button key={account.id} type="button" className={styles.accountTile}
                onClick={() => setEditing({ kind: 'account', platform, account })}>
                <span className={styles.tileName}>{labels.get(account.id)?.withinPlatform ?? displayName(account.name)}</span>
                <span className={styles.tileMeta}>{[plan, account.openedOn].filter(Boolean).join(' · ') || '—'}</span>
                <span className={styles.tileBadges}>
                  <AccountBadge value={account.stage ?? 'Evaluation'} />
                  <AccountBadge value={account.status ?? 'Active'} />
                </span>
              </button>
            );
          };
          return (
            <div key={platform.id} role="group" aria-label={name} className={styles.platform}>
              <div className={styles.platformHeader}>
                <button type="button" className={styles.platformName}
                  aria-label={t('settings.renamePlatformNamed', { name })}
                  onClick={() => setEditing({ kind: 'platform', platform })}>
                  {name}<Icon name="pencil" size={13} />
                </button>
                <ActionButton icon="plus" tone="soft" label={t('settings.addAccount')}
                  onClick={() => setEditing({ kind: 'account', platform })} />
                {!demo && <ActionButton icon="trash" tone="danger" label={t('settings.deletePlatformNamed', { name })}
                  onClick={() => setDeleting(platform)} />}
              </div>
              <div className={styles.accountList}>
                {platform.accounts.length === 0 && <span className={styles.empty}>{t('settings.noAccount')}</span>}
                <div className={styles.accountGrid}>
                  {platform.accounts.filter((a) => !a.archivedAt).map(tile)}
                </div>
                {archived.length > 0 && (
                  <details className={styles.archivedGroup}>
                    <summary className={styles.archivedToggle} aria-label={t('settings.archivedGroup', { count: archived.length })}>
                      <Icon name="archive" size={17} />{archived.length}<Icon name="chevronDown" size={14} />
                    </summary>
                    <div className={styles.accountGrid}>{archived.map(tile)}</div>
                  </details>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {editing && (
        <SettingsEditor target={editing} controller={controller} onClose={() => setEditing(null)}
          context={editing.kind === 'account'
            ? (editing.account && labels.get(editing.account.id)?.full) ?? displayName(editing.platform.name)
            : undefined} />
      )}
      <ConfirmDialog open={!!deleting} busy={busy} title={t('settings.deletePlatformTitle')}
        message={t('settings.deletePlatformConfirm', { name: deleting ? displayName(deleting.name) : '' })}
        confirmIcon="trash" confirmLabel={t('common.delete')} onConfirm={remove} onCancel={() => setDeleting(null)} />
    </>
  );
}

const STAGE_OPTIONS: AccountStage[] = ['Evaluation', 'Funded'];
const STATUS_OPTIONS: AccountStatus[] = ['Active', 'Passed', 'Blown', 'Closed'];
const PLAN_SIZE_PRESETS = [25000, 50000, 100000, 150000];

function SettingsEditor({ target, context, controller, onClose }: {
  target: Target;
  context?: string;
  controller: Controller;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const demo = useIsDemoAccount();
  const formId = useId();
  const account = target.kind === 'account' ? target.account : undefined;
  const initialName = (target.kind === 'platform' ? target.platform : account)?.name ?? '';
  const [name, setName] = useState(initialName);
  const [amount, setAmount] = useState(String(account?.planSize ?? ''));
  const [stage, setStage] = useState<AccountStage>(account?.stage ?? 'Evaluation');
  const [status, setStatus] = useState<AccountStatus>(account?.status ?? 'Active');
  const [openedOn, setOpenedOn] = useState(account?.openedOn ?? '');
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<'discard' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const planSize = parseTradeDecimal(amount, 2);
  const invalid = !!amount.trim() && (planSize === null || planSize <= 0 || planSize > 10_000_000);
  const dirty = name.trim() !== initialName || amount !== String(account?.planSize ?? '') ||
    stage !== (account?.stage ?? 'Evaluation') || status !== (account?.status ?? 'Active') ||
    openedOn !== (account?.openedOn ?? '');
  const title = target.kind === 'platform'
    ? t(target.platform ? 'settings.renamePlatform' : 'settings.newPlatform')
    : t(account ? 'settings.editAccount' : 'settings.newAccount');
  const canSave = !demo && !busy && !invalid && !!name.trim() && dirty;
  const close = () => {
    if (busy) return;
    if (dirty) setConfirm('discard');
    else onClose();
  };

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    const clean = name.trim();
    const details = { name: clean, planSize, stage, status, openedOn: openedOn || null };
    const failure = target.kind === 'platform'
      ? target.platform ? await controller.renamePlatform(target.platform.id, clean) : await controller.addPlatform(clean)
      : account ? await controller.updateAccount(account.id, details) : await controller.addAccount(target.platform.id, details);
    setBusy(false);
    setError(failure);
    if (!failure) onClose();
  };

  const changeAccount = async (action: 'archive' | 'delete') => {
    if (demo || !account || dirty || busy) return;
    setBusy(true);
    const ok = action === 'delete'
      ? await controller.removeAccount(account.id)
      : await controller.setAccountArchived(account.id, !account.archivedAt);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <>
      <Modal open title={title} onClose={close}
        subtitle={(context || demo) && (
          <>
            {context && <span className={styles.context}>{context}</span>}
            {demo && <div>{t('shell.demoShort')}</div>}
          </>
        )}
        footer={
          <>
            <ActionButton icon="close" tone="soft" disabled={busy} onClick={close} label={t('common.cancel')} />
            <ActionButton icon="check" tone="primary" type="submit" form={formId} disabled={!canSave}
              busy={busy && !confirm && dirty} label={t(busy && !confirm && dirty ? 'journal.saving' : 'common.save')} />
          </>
        }>
        <form id={formId} onSubmit={(e) => { e.preventDefault(); void save(); }} onChange={() => setError(null)}
          onKeyDown={(e) => { if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault(); }}>
          <fieldset className={styles.editFields} disabled={busy}>
            <label className={styles.accountField}>
              <span className={styles.accountFieldLabel}>{t(target.kind === 'platform' ? 'settings.platformName' : 'settings.accountName')}</span>
              <input className={styles.accountFieldInput} value={name} maxLength={128} data-initial-focus
                required onChange={(e) => setName(e.target.value)} />
            </label>
            {target.kind === 'account' && (
              <>
                <div className={styles.accountField}>
                  <span className={styles.accountFieldLabel}>{t('settings.planSize')}</span>
                  <div className={styles.planControl}>
                    <input className={`${styles.accountFieldInput} ${styles.planInput} mono`}
                      inputMode="decimal" aria-label={t('settings.planSize')} value={amount}
                      aria-invalid={invalid} aria-describedby={invalid ? formId + '-amount' : undefined}
                      onChange={(e) => setAmount(e.target.value)} />
                    <span className={styles.planPresets}>
                      {PLAN_SIZE_PRESETS.map((size) => (
                        <button key={size} type="button" aria-pressed={planSize === size} className={`${styles.planPresetBtn} mono`}
                          onClick={() => { setAmount(String(size)); setError(null); }}>
                          {size / 1000}K
                        </button>
                      ))}
                    </span>
                  </div>
                  {invalid && <span role="alert" id={formId + '-amount'} className={styles.tradeDataError}>{t('settings.invalidPlan')}</span>}
                </div>
                <Choice label={t('settings.stage')} options={STAGE_OPTIONS} value={stage} onChange={setStage}
                  text={(option) => t(`account.stage.${option}`)} />
                <Choice label={t('settings.status')} options={STATUS_OPTIONS} value={status} onChange={setStatus}
                  text={(option) => t(`account.status.${option}`)} />
                <label className={styles.accountField}>
                  <span className={styles.accountFieldLabel}>{t('settings.openedOn')}</span>
                  <SingleDatePicker clearable value={openedOn} triggerClassName={styles.accountFieldInput}
                    placeholder={t('settings.openedOn')} onChange={setOpenedOn} />
                </label>
              </>
            )}
            {error && <div role="alert" className={styles.tradeDataError}>{error}</div>}
            {account && !demo && (
              <div>
                <div className={styles.modalActions}>
                  <ActionButton icon={account.archivedAt ? 'undo' : 'archive'} tone="soft" disabled={dirty}
                    label={t(account.archivedAt ? 'settings.unarchiveAccount' : 'settings.archiveAccount')}
                    onClick={() => void changeAccount('archive')} />
                  <ActionButton icon="trash" tone="danger" label={t('common.delete')} disabled={dirty}
                    onClick={() => setConfirm('delete')} />
                </div>
                <div className={styles.hint}>{t(dirty ? 'settings.saveFirst' : 'settings.archiveHint')}</div>
              </div>
            )}
          </fieldset>
        </form>
      </Modal>
      <ConfirmDialog open={confirm !== null} busy={busy}
        title={t(confirm === 'discard' ? 'journal.discardTitle' : 'settings.deleteAccountTitle')}
        message={confirm === 'discard' ? t('journal.discardHint') : t('settings.deleteAccountConfirm', { name: context })}
        confirmIcon="trash" confirmLabel={t(confirm === 'discard' ? 'journal.discard' : 'common.delete')}
        onConfirm={() => confirm === 'discard' ? onClose() : void changeAccount('delete')}
        onCancel={() => setConfirm(null)} />
    </>
  );
}

function Choice<T extends AccountStage | AccountStatus>({ label, options, value, onChange, text }: {
  label: string;
  options: T[];
  value: T;
  onChange: (next: T) => void;
  text: (option: T) => string;
}) {
  return (
    <div className={styles.accountField}>
      <span className={styles.accountFieldLabel}>{label} · <strong>{text(value)}</strong></span>
      <div className={styles.segmented} role="group" aria-label={label}>
        {options.map((option) => (
          <button key={option} type="button" aria-pressed={value === option} className={styles.segBtn}
            aria-label={text(option)} onClick={() => onChange(option)}>
            <AccountBadge value={option} plain />
          </button>
        ))}
      </div>
    </div>
  );
}
