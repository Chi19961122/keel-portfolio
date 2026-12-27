import { PORTFOLIO } from '@/lib/apiConfig';
import { strategyLabel, tradeGroup, tradeGroups } from '@/lib/strategy';
import { useRef, useState } from 'react';
import { AccountName } from '@/features/settings/AccountName';
import type { AccountNames } from '@/lib/accountLabel';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { useInstruments } from '@/features/instruments/useInstruments';
import type { SavedLocation } from '@/components/SavedRecord/useSavedRecord';
import { TradeActions } from '@/features/trades/TradeActions';
import { toMetricsLang } from '@/i18n';
import { fmtMoneyExact, fmtShortDate } from '@/lib/format';
import { pnlColor } from '@/lib/outcomes';
import { fmtPriceBySymbol } from '@/lib/priceFormat';
import { formatR } from '@/lib/tradeForm';
import { useUiStore } from '@/store/uiStore';
import type { Trade } from '@/types/trade';
import { TradeDeleteDialog } from './TradeDeleteDialog';
import styles from './TradeLog.module.css';

interface TagFilter {
  activeTag: string;
  onPickTag: (tag: string, button: HTMLButtonElement) => void;
}

/** 用同一筆的標籤篩選，不觸發外層交易編輯。 */
export function TradeTag({ tag, activeTag, onPickTag }: TagFilter & { tag: string }) {
  const { t } = useTranslation();
  const selected = tag === activeTag;
  const group = tradeGroups[tradeGroup(tag)];
  const label = strategyLabel(tag, t);
  return (
    <button type="button" className={styles.tagChip}
      aria-label={t(group.filter, { tag: label })} aria-pressed={selected}
      onClick={(event) => {
        event.stopPropagation();
        onPickTag(tag, event.currentTarget);
      }}>
      <span>{group.icon !== 'tags' && <Icon name={selected ? 'check' : group.icon} size={13} />}{label}</span>
    </button>
  );
}

interface Props extends TagFilter {
  trades: Trade[];
  location: SavedLocation;
  averageLoss: number | null;
  names: ReadonlyMap<string, AccountNames>;
}

/** 手機及平板共用。左滑保留快捷操作，平常只提供目前看得見的按鈕給鍵盤走訪。 */
export function TradeCards({ location, trades, averageLoss, names, activeTag, onPickTag }: Props) {
  const { t, i18n } = useTranslation();
  const { data: instruments } = useInstruments();
  const multi = useUiStore((s) => s.activeAccountIds.length > 1);
  const openEdit = useUiStore((s) => s.openTradeModal);
  const [deleting, setDeleting] = useState<Trade | null>(null);
  const [swipedId, setSwipedId] = useState<string | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const handled = useRef(false);

  function pointerDown(e: React.PointerEvent) {
    handled.current = false;
    if (PORTFOLIO || !e.isPrimary || (e.target as HTMLElement).closest('button')) return;
    start.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function pointerUp(e: React.PointerEvent, id: string) {
    const origin = start.current;
    start.current = null;
    if (!origin || !e.isPrimary) return;
    const dx = e.clientX - origin.x;
    if (Math.abs(dx) <= 35 || Math.abs(dx) < Math.abs(e.clientY - origin.y)) return;
    handled.current = true;
    setSwipedId(dx < 0 ? id : null);
  }

  return (
    <>
      <ul className={styles.cardList}>
        {trades.map((trade) => {
          const swiped = !PORTFOLIO && trade.id === swipedId;
          const account = names.get(trade.accountId);
          const detail = [account?.full ?? '—', trade.date, trade.sym, fmtMoneyExact(trade.pnl)].join(' · ');
          const long = trade.side === 'Long';
          return (
            <li key={trade.id} className={styles.swipeCard}
              onKeyDown={(e) => { if (e.key === 'Escape') setSwipedId(null); }}>
              {swiped && (
                <div className={styles.swipeActions}>
                  <button type="button" className={`${styles.swipeAction} ${styles.swipeEdit}`}
                    aria-label={t('tradelog.editTrade')} aria-description={detail} onClick={() => openEdit(trade)}>
                    <Icon name="pencil" size={17} />
                  </button>
                  <button type="button" className={`${styles.swipeAction} ${styles.swipeDelete}`}
                    aria-label={t('tradelog.deleteTrade')} aria-description={detail} onClick={() => setDeleting(trade)}>
                    <Icon name="trash" size={17} />
                  </button>
                </div>
              )}
              <div
                data-located={location.id === trade.id || undefined}
                className={`${styles.swipeFace} ${swiped ? styles.swiped : ''}`}
                onPointerDown={pointerDown}
                onPointerCancel={() => { start.current = null; }}
                onPointerUp={(e) => pointerUp(e, trade.id)}
                onClick={() => {
                  if (handled.current) return;
                  if (swipedId) setSwipedId(null);
                  else openEdit(trade);
                }}
              >
                <div className={styles.cardTop}>
                  <span className={styles.cardBadge} style={{
                    background: long ? 'var(--long-badge-bg)' : 'var(--short-badge-bg)',
                    color: long ? 'var(--long-badge-ink)' : 'var(--short-badge-ink)',
                  }}>
                    <Icon name={long ? 'arrowUpRight' : 'arrowDownRight'} hint={t(long ? 'tradelog.filterLong' : 'tradelog.filterShort')} />
                    <span className="sr-only">{t(long ? 'side.long' : 'side.short')}</span>
                  </span>
                  <strong className={styles.cardSym}>{trade.sym}</strong>
                  <span className={styles.cardDate}>{fmtShortDate(trade.date, toMetricsLang(i18n.language))}</span>
                  <div className={styles.cardRight} style={{ color: pnlColor(trade.pnl) }}>
                    <div className={styles.cardPnl}>{fmtMoneyExact(trade.pnl)}</div>
                    <div className={styles.cardR} data-hint={t('tradelog.colR')}>{formatR(trade.pnl, averageLoss)}</div>
                  </div>
                </div>
                <div className={multi ? styles.cardAccount : 'sr-only'}><AccountName entry={account} /></div>
                <div className={styles.cardBottom}>
                <div className={styles.cardMeta}>
                  <span className={styles.cardFlow}>
                    {fmtPriceBySymbol(trade.entry, trade.sym, instruments)} → {fmtPriceBySymbol(trade.exit, trade.sym, instruments)} × {trade.qty}
                  </span>
                  {trade.tags.map((tag) => (
                    <TradeTag key={tag} tag={tag} activeTag={activeTag} onPickTag={(value, button) => {
                      setSwipedId(null);
                      onPickTag(value, button);
                    }} />
                  ))}
                </div>
                <div className={styles.cardActions}>
                  <TradeActions location={location} trade={trade} account={account?.full ?? '—'} />
                </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {!PORTFOLIO && deleting && (
        <TradeDeleteDialog trade={deleting} onCancel={() => setDeleting(null)}
          onDeleted={() => { setDeleting(null); setSwipedId(null); }} />
      )}
    </>
  );
}
