import { useId, useState, type CSSProperties } from 'react';
import { useManualForm } from '@/components/ConfirmDialog/useManualForm';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { useTranslation } from 'react-i18next';
import { newWriteId } from '@/lib/writeId';
import { Icon, type IconName } from '@/components/Icon/Icon';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Dropdown } from '@/components/Dropdown/Dropdown';
import { Modal } from '@/components/Modal/Modal';
import { SingleDatePicker } from '@/components/SingleDatePicker/SingleDatePicker';
import { TransactionDeleteDialog } from './TransactionDeleteDialog';
import { MAX_TRANSACTION_AMOUNT, parseTransactionAmount } from '@/lib/funding';
import { fmtMoneyExact } from '@/lib/format';
import { pnlColor } from '@/lib/outcomes';
import { useUiStore, NAME_TRANSLATIONS } from '@/store/uiStore';
import { useTransactionMutations } from '@/features/transactions/useTransactionMutations';
import { toMetricsLang } from '@/i18n';
import { todayISO } from '@/lib/today';
import { prefillAccountId } from '@/lib/tradeForm';
import { buildAccountOptions } from '@/lib/accountLabel';
import { ApiStatusError, writeFailureText } from '@/lib/apiError';
import { TRANSACTION_TYPES, type AccountTransaction, type TransactionType } from '@/types/transaction';
import styles from './TransactionModal.module.css';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved?: (transaction: AccountTransaction) => void;
  /** 編輯模式帶入的流水；null 為新增模式。 */
  editing: AccountTransaction | null;
  /** 僅用於新增，從明確的單一類別篩選帶入。 */
  initialType?: TransactionType;
}

/**
 * 新增／編輯資金帳本流水的彈窗。金額欄一律填正數，符號由後端／mock 依 type 決定（見
 * useTransactionMutations 註解）；備註欄一律 `<textarea>` 純文字＋React 文字節點渲染
 * （安全審查第 7 條：禁止 contentEditable/innerHTML 樣板）。
 */
export function TransactionModal(props: Props) {
  return props.open ? <TransactionForm key={props.editing?.id ?? 'new'} {...props} /> : null;
}

function TransactionForm({ open, onClose, editing, onSaved, initialType = 'eval_fee' }: Props) {
  const { t, i18n } = useTranslation();
  const demo = useIsDemoAccount();
  const isZh = toMetricsLang(i18n.language) === 'zh';
  const platforms = useUiStore((s) => s.platforms);
  const activeAccountIds = useUiStore((s) => s.activeAccountIds);
  const [requestId] = useState(newWriteId);
  const { create, update } = useTransactionMutations();
  const amountHintId = useId();
  const stageHintId = useId();

  const displayName = (name: string) => (isZh ? (NAME_TRANSLATIONS[name] ?? name) : name);
  // 單一權威：撞名帳戶（同一 firm 可有兩個同名帳戶）的消歧交給 buildAccountOptions，
  // 不在這裡自己 flatMap 拼字串（見 lib/accountLabel.ts 的架構註解）。
  const accountOptions = buildAccountOptions(platforms, displayName);

  const [badAmount, setBadAmount] = useState(false);
  const { draft, change, requestExit, confirmation } = useManualForm(() => ({
    // 新增且只勾一個帳戶才預填，避免將流水記在猜測的帳戶。
    accountId: editing?.accountId ?? prefillAccountId(activeAccountIds),
    type: editing?.type ?? initialType,
    amount: editing ? String(Math.abs(editing.amount)) : '',
    occurredOn: editing?.occurredOn ?? todayISO(),
    note: editing?.note ?? '',
  }), badAmount);
  const { accountId, type, amount, occurredOn, note } = draft;
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // 存檔失敗時就地顯示的訊息（null＝沒有失敗）。成功才關窗、失敗留在表單上且內容不動——
  // 理由同 AddEditTradeModal 的 saveError：舊的「送出即關窗」讓失敗看起來像「按了沒反應」。
  const [saveError, setSaveError] = useState<string | null>(null);
  // 請求進行中鎖住 Save，避免表單留在畫面上的等待期間被連點送出兩筆。
  const saving = create.isPending === true || update.isPending === true;

  // #17：種子 ID 不一定還存在，無法解析時以空值顯示，禁止自動選取第一個帳戶。
  const accountResolvable = accountOptions.some((a) => a.id === accountId);
  // #19：編輯時鎖定原帳戶。失效帳戶顯示專屬狀態，PUT 仍不帶 accountId。
  const accountMissing = editing !== null && accountResolvable === false;
  // canSave／送出邏輯維持原判準：新增模式一定要解得到；編輯模式跟帳戶解不解得到無關
  // （PUT 根本不帶 accountId，帳戶已刪不影響能不能改這筆流水的其他欄位）。
  const accountValid = editing ? true : accountResolvable;

  // 帳戶封存後仍可能收到出金，選單保留這些帳戶並標示狀態。
  const accounts = new Map(platforms.flatMap((p) => p.accounts.map((a) => [a.id, a] as const)));
  const stageMismatch = type === 'payout' && accounts.get(accountId)?.stage === 'Evaluation';
  const parsedAmount = badAmount ? null : parseTransactionAmount(amount);
  const invalidAmount = badAmount || amount !== '' && parsedAmount == null;
  const signedAmount = parsedAmount == null ? null : type === 'payout' ? parsedAmount : -parsedAmount;
  const signedText = signedAmount == null ? (type === 'payout' ? '+$' : '−$') : fmtMoneyExact(signedAmount);
  const canSave = !demo && accountValid && parsedAmount != null && !stageMismatch && occurredOn !== '';

  const handleSave = () => {
    if (!canSave || saving || parsedAmount == null) return;
    setSaveError(null);
    const input = { type, amount: parsedAmount, occurredOn, note: note.trim() === '' ? null : note.trim() };
    const callbacks = {
      onSuccess: (transaction: AccountTransaction) => {
        onSaved?.(transaction);
        onClose();
      },
      onError: (err: unknown) => setSaveError(
        type === 'payout' && err instanceof ApiStatusError && err.status === 409
          ? t('funding.evaluationPayout')
          : writeFailureText(err, editing ? 'save' : 'create', (key) => t(key)),
      ),
    };
    if (editing) {
      update.mutate({ id: editing.id, input }, callbacks);
    } else {
      create.mutate({ accountId, input, requestId }, callbacks);
    }
  };

  const footer = (
    <>
      {editing && (
        <ActionButton icon="trash" tone="danger" label={t('common.delete')} disabled={saving}
          onClick={() => setConfirmingDelete(true)} />
      )}
      <div className={styles.footerSpacer}>
        {stageMismatch && (
          <div className={styles.saveError} id={stageHintId} role="alert">{t('funding.evaluationPayout')}</div>
        )}
      </div>
      <ActionButton icon="close" tone="soft" label={t('common.cancel')} disabled={saving}
        onClick={() => requestExit(onClose)} />
      <ActionButton icon="check" tone="primary" label={t('common.save')} disabled={!canSave}
        busy={saving} onClick={handleSave} />
    </>
  );

  return (
    <Modal
      open={open}
      onClose={() => { if (!saving) requestExit(onClose); }}
      title={editing ? t('funding.editTitle') : t('funding.addTitle')}
      subtitle={demo && t('shell.demoShort')}
      footer={footer}
      stickyFooter
      width={420}
    >
      <fieldset className={styles.form} disabled={saving} onChange={() => setSaveError(null)}>
        <Field icon="wallet" label={t('funding.account')}>
          <Dropdown label={t('funding.account')}
            initialFocus={!accountValid} required={!editing} disabled={!!editing || saving}
            value={accountResolvable ? accountId : ''}
            placeholder={t(accountMissing ? 'funding.accountMissing' : 'funding.selectAccount')}
            onChange={id => { change({ accountId: id }); setSaveError(null); }}
            options={accountOptions.map(a => ({
              value: a.id, label: a.label + (accounts.get(a.id)?.archivedAt ? ' · ' + t('shell.archivedTag') : ''),
            }))}
          />
        </Field>

        <Field icon="tags" label={t('funding.type_')}>
          <Dropdown label={t('funding.type_')} value={type} disabled={saving}
            invalid={stageMismatch} describedBy={stageMismatch ? stageHintId : undefined}
            onChange={next => { change({ type: next as TransactionType }); setSaveError(null); }}
            options={TRANSACTION_TYPES.map(value => ({ value, label: t(`funding.type.${value}`) }))}
          />
        </Field>

        <div className={styles.amountRow}>
          <Field icon={type === 'payout' ? 'cashIn' : 'cashOut'} label={t('funding.amount')}>
            <input
              className={`${styles.input} mono`}
              type="number"
              min="0.01"
              max={MAX_TRANSACTION_AMOUNT}
              step="0.01"
              inputMode="decimal"
              data-initial-focus={accountValid || undefined}
              aria-invalid={invalidAmount}
              aria-describedby={amountHintId}
              placeholder="0.00"
              value={amount}
              onInput={(e) => setBadAmount(e.currentTarget.validity.badInput)}
              onChange={(e) => change({ amount: e.target.value })}
            />
          </Field>
          {invalidAmount ? (
            <span id={amountHintId} className={styles.saveError} role="alert">{t('funding.amountError')}</span>
          ) : (
            <div className={styles.preview} id={amountHintId}>
              <span className="sr-only">{t('funding.amountHelp')}</span>
              <output aria-label={t('funding.signedAmount')} style={{
                '--length': signedText.length, color: pnlColor(type === 'payout' ? 1 : -1),
              } as CSSProperties}>
                {signedText}
              </output>
            </div>
          )}
        </div>

        <Field icon="calendar" label={t('funding.occurredOn')}>
          <SingleDatePicker
            value={occurredOn}
            onChange={(occurredOn) => change({ occurredOn })}
            triggerClassName={`${styles.input} mono`}
            placeholder={t('funding.occurredOn')}
          />
        </Field>

        <Field icon="notebook" label={t('funding.note')}>
          <textarea
            className={styles.textarea}
            maxLength={500}
            rows={3}
            value={note}
            onChange={(e) => change({ note: e.target.value })}
            aria-description={t('funding.notePlaceholder')}
          />
        </Field>

        {saveError !== null && (
          <div className={styles.saveError} role="alert">
            {saveError}
          </div>
        )}
      </fieldset>

      {confirmation}
      {confirmingDelete && editing && (
        <TransactionDeleteDialog
          transaction={editing}
          onCancel={() => setConfirmingDelete(false)}
          onDeleted={() => { setConfirmingDelete(false); onClose(); }}
        />
      )}
    </Modal>
  );
}

function Field({ icon, label, children }: { icon: IconName; label: string; children: React.ReactNode }) {
  return (
    <label className={styles.field}>
      <span className={styles.label} data-hint={label}><Icon name={icon} size={19} /><span className="sr-only">{label}</span></span>
      {children}
    </label>
  );
}
