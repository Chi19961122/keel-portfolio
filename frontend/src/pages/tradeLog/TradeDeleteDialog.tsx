import { useState } from 'react';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { useTradeMutations } from '@/features/trades/useTradeMutations';
import { useAccountLabels } from '@/features/settings/useAccountLabels';
import { writeFailureText } from '@/lib/apiError';
import { fmtMoneyExact } from '@/lib/format';
import { pnlColor } from '@/lib/outcomes';
import type { Trade } from '@/types/trade';

interface Props {
  trade: Trade;
  onCancel: () => void;
  onDeleted: () => void;
}

/** 清單和編輯窗都使用已入帳的原始交易，不讀還沒儲存的欄位。 */
export function TradeDeleteDialog({ trade, onCancel, onDeleted }: Props) {
  const { t } = useTranslation();
  const demo = useIsDemoAccount();
  const account = useAccountLabels().get(trade.accountId);
  const { remove } = useTradeMutations();
  const [error, setError] = useState<string | null>(null);

  return (
    <ConfirmDialog
      open
      title={t('tradeForm.deleteTitle')}
      message={demo ? t('shell.demoShort') : t('tradeForm.deleteConfirm', { sym: trade.sym })}
      details={[
        { label: t('tradelog.colDate'), value: <span className="mono">{trade.date}</span> },
        { label: t('tradelog.colAccount'), value: account ?? t('tradeForm.accountMissing') },
        { label: t('tradelog.colSymbol'), value: trade.sym },
        { label: t('tradelog.colSide'), value: `${t(trade.side === 'Long' ? 'side.long' : 'side.short')} × ${trade.qty}` },
        {
          label: t('tradelog.colPnl'),
          value: <span className="mono" style={{ color: pnlColor(trade.pnl) }}>{fmtMoneyExact(trade.pnl)}</span>,
        },
      ]}
      confirmIcon="trash" confirmLabel={t('tradeForm.delete')}
      confirmDisabled={demo}
      error={error}
      busy={remove.isPending}
      onConfirm={() => {
        if (demo || remove.isPending) return;
        setError(null);
        remove.mutate(trade.id, {
          onSuccess: () => onDeleted(),
          onError: (err) => setError(writeFailureText(err, 'delete', (key) => t(key))),
        });
      }}
      onCancel={onCancel}
    />
  );
}
