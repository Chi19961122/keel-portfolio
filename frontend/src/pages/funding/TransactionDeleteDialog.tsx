import { useState } from 'react';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { useAccountLabels } from '@/features/settings/useAccountLabels';
import { useTransactionMutations } from '@/features/transactions/useTransactionMutations';
import { writeFailureText } from '@/lib/apiError';
import { fmtMoneyExact } from '@/lib/format';
import { pnlColor } from '@/lib/outcomes';
import type { AccountTransaction } from '@/types/transaction';

interface Props {
  transaction: AccountTransaction;
  onCancel: () => void;
  onDeleted: () => void;
}

/** 從清單或編輯窗刪除時，核對同一份已入帳資料。 */
export function TransactionDeleteDialog({ transaction, onCancel, onDeleted }: Props) {
  const { t } = useTranslation();
  const demo = useIsDemoAccount();
  const account = useAccountLabels().get(transaction.accountId);
  const { remove } = useTransactionMutations();
  const [error, setError] = useState<string | null>(null);
  const { amount, occurredOn, type, note } = transaction;

  return (
    <ConfirmDialog
      open
      title={t('funding.deleteTitle')}
      message={demo ? t('shell.demoShort') : t('funding.deleteConfirm')}
      details={[
        { label: t('funding.colDate'), value: <span className="mono">{occurredOn}</span> },
        { label: t('funding.colAccount'), value: account ?? t('funding.accountMissing') },
        { label: t('funding.colType'), value: t(`funding.type.${type}`) },
        {
          label: t('funding.colAmount'),
          value: <span className="mono" style={{ color: pnlColor(amount) }}>{fmtMoneyExact(amount)}</span>,
        },
        ...(note ? [{ label: t('funding.colNote'), value: note }] : []),
      ]}
      confirmIcon="trash" confirmLabel={t('common.delete')}
      confirmDisabled={demo}
      error={error}
      busy={remove.isPending}
      onConfirm={() => {
        if (demo || remove.isPending) return;
        setError(null);
        remove.mutate(transaction.id, {
          onSuccess: () => onDeleted(),
          onError: (err) => setError(writeFailureText(err, 'delete', (key) => t(key))),
        });
      }}
      onCancel={onCancel}
    />
  );
}
