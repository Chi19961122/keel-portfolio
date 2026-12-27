import { PORTFOLIO } from '@/lib/apiConfig';
import { useTranslation } from 'react-i18next';
import { etfName, twd } from '@/lib/etf';
import { toMetricsLang } from '@/i18n';
import { fmtFullDate, fmtMoneyExact } from '@/lib/format';
import { Icon } from '@/components/Icon/Icon';
import { useUiStore } from '@/store/uiStore';
import type { SavedLocation } from '@/components/SavedRecord/useSavedRecord';
import type { Trade } from '@/types/trade';
import styles from './TradeActions.module.css';

interface Props {
  trade: Trade;
  account: string;
  location?: SavedLocation;
}

/** 不依賴整列點擊或左滑也能操作，清單與近期交易共用。 */
export function TradeActions({ trade, account, location }: Props) {
  const located = location?.id === trade.id;
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const date = fmtFullDate(trade.date, lang);
  const detail = PORTFOLIO
    ? [account, date, trade.sym, etfName(trade.sym, lang), trade.qty + (lang === 'zh' ? ' 股' : ' shares'), twd(trade.entry, 2)].join(' · ')
    : [account, date, trade.sym, t(trade.side === 'Long' ? 'side.long' : 'side.short'), fmtMoneyExact(trade.pnl)].join(' · ');
  const edit = useUiStore((s) => s.openTradeModal);
  const journal = useUiStore((s) => s.openJournalModal);
  return (
    <div className={styles.actions}>
      {located && location.restoreButton}
      <button
        ref={located ? location.edit : undefined}
        type="button"
        data-return-focus={`edit-${trade.id}`}
        aria-label={PORTFOLIO ? (lang === 'zh' ? '查看買進明細' : 'View purchase details') : t('tradelog.editTrade')}
        aria-description={detail}
        onClick={(e) => { e.stopPropagation(); edit(trade); }}
      >
        <Icon name={PORTFOLIO ? 'eye' : 'pencil'} size={19} />
      </button>
      <button
        type="button"
        data-return-focus={trade.id}
        aria-label={t('tradelog.openJournal')}
        aria-description={detail}
        onClick={(e) => { e.stopPropagation(); journal(trade, 'notes'); }}
      >
        <Icon name="notebook" size={19} />
      </button>
    </div>
  );
}
