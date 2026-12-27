import { useTranslation } from 'react-i18next';
import { AccountName } from '@/features/settings/AccountName';
import { TradeActions } from '@/features/trades/TradeActions';
import { toMetricsLang } from '@/i18n';
import type { AccountNames } from '@/lib/accountLabel';
import { etfName, etfSummary, twd } from '@/lib/etf';
import { fmtFullDate, fmtPct, fmtShortDate } from '@/lib/format';
import { pnlColor } from '@/lib/outcomes';
import { useUiStore } from '@/store/uiStore';
import type { Trade } from '@/types/trade';
import { TradeTag } from './TradeCards';
import { purchaseLabels, type ListKey, type ListSort } from './purchaseSort';
import styles from './TradeLog.module.css';

interface Props {
  trades: Trade[];
  cards: boolean;
  names: ReadonlyMap<string, AccountNames>;
  activeTag: string;
  onPickTag: (tag: string, button: HTMLButtonElement) => void;
  sort: ListSort | null;
  onSort: (key: ListKey) => void;
}

export function PurchaseRows({ trades, cards, names, activeTag, onPickTag, sort, onSort }: Props) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const zh = lang === 'zh';
  const labels = purchaseLabels(zh);
  const multi = useUiStore(s => s.activeAccountIds.length > 1);
  const open = useUiStore(s => s.openTradeModal);
  const rows = trades.map(trade => {
    const account = names.get(trade.accountId);
    const fund = etfName(trade.sym, lang);
    const { cost, pnl, returnPct } = etfSummary([trade]);
    const color = pnlColor(pnl);
    const rate = returnPct == null ? '—' : fmtPct(returnPct, 2);
    const shares = trade.qty.toLocaleString('en-US');
    const date = <time dateTime={trade.date} aria-label={fmtFullDate(trade.date, lang)}>{fmtShortDate(trade.date, lang)}</time>;
    const tags = trade.tags.map(tag => <TradeTag key={tag} tag={tag} activeTag={activeTag} onPickTag={onPickTag} />);
    const actions = <TradeActions trade={trade} account={account?.full ?? '—'} />;
    if (cards) {
      return (
        <li key={trade.id} className={styles.swipeCard}>
          <div className={styles.swipeFace} onClick={() => open(trade)}>
            <div className={styles.cardTop}>
              <strong className={styles.cardSym}>{trade.sym}</strong>
              <span className={styles.cardDate}>{date}</span>
              <div className={styles.cardRight} style={{ color }}>
                <div className={styles.cardPnl}><span className="sr-only">{labels.pnl} </span>{twd(pnl, 2)}</div>
                <div className={styles.cardR}><span className="sr-only">{labels.returnPct} </span>{rate}</div>
              </div>
            </div>
            <div className={styles.purchaseName}>{fund}{multi && <> · <AccountName entry={account} /></>}</div>
            <div className={styles.purchaseCost}>
              <span>{shares} {zh ? '股' : 'shares'} × {twd(trade.entry, 2)}</span>
              <span>{labels.cost} {twd(cost, 2)}</span>
            </div>
            <div className={styles.cardBottom}>
              <div className={styles.cardMeta}>{tags}</div>
              <div className={styles.cardActions}>{actions}</div>
            </div>
          </div>
        </li>
      );
    }
    return (
      <tr key={trade.id} className={styles.row} onClick={() => open(trade)}>
        <td className={styles.tradeDate}>{date}{multi && <div className={styles.purchaseName}><AccountName entry={account} /></div>}</td>
        <td className={styles.sym}>{trade.sym}<div className={styles.purchaseName}>{fund}</div></td>
        <td className={styles.mono}>{shares}</td>
        <td className={styles.mono}>{twd(trade.entry, 2)}</td>
        <td className={styles.mono}>{twd(trade.exit, 2)}</td>
        <td className={styles.mono}>{twd(cost, 2)}</td>
        <td className={`${styles.mono} ${styles.booked}`} style={{ color }}>{twd(pnl, 2)}</td>
        <td className={styles.mono} style={{ color }}>{rate}</td>
        <td><div className={styles.tags}>{tags}</div></td>
        <td>{actions}</td>
      </tr>
    );
  });
  if (cards) return <ul className={styles.cardList}>{rows}</ul>;

  return (
    <table className={`${styles.table} ${styles.purchases}`}>
      <thead>
        <tr>
          {(Object.keys(labels) as (keyof typeof labels)[]).map(key => {
            const direction = sort?.key === key ? sort.dir : null;
            return (
              <th scope="col" key={key} className={`${styles.sortable} ${key === 'date' || key === 'sym' ? '' : styles.num}`}
                aria-sort={direction ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
                <button type="button" onClick={() => onSort(key)}>
                  {labels[key]}<span aria-hidden="true">{direction && (direction === 'asc' ? '▲' : '▼')}</span>
                </button>
              </th>
            );
          })}
          <th scope="col">{t('tradelog.colTags')}</th>
          <th scope="col"><span className="sr-only">{t('common.actions')}</span></th>
        </tr>
      </thead>
      <tbody>{rows}</tbody>
    </table>
  );
}
