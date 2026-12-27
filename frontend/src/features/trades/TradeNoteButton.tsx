import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { fmtMoneyExact } from '@/lib/format';
import { useUiStore } from '@/store/uiStore';
import type { Trade } from '@/types/trade';

/** 從統計明細續寫。保留外層的分頁、捲動和原始交易識別。 */
export function TradeNoteButton({ trade, account }: { trade: Trade; account?: string }) {
  const { t } = useTranslation();
  const open = useUiStore(s => s.openJournalModal);
  const side = t(trade.side === 'Long' ? 'side.long' : 'side.short');
  const description = [trade.date, trade.sym, account, side, fmtMoneyExact(trade.pnl)].filter(Boolean).join(' · ');
  return (
    <ActionButton icon="notebook" label={t('tradelog.openJournal')} aria-description={description}
      onClick={() => open(trade, 'notes')} />
  );
}
