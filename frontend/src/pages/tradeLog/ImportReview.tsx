import { TradeLabel } from '@/features/trades/TradeLabel';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Pager } from '@/components/Pager/Pager';
import { SegmentedControl } from '@/components/SegmentedControl/SegmentedControl';
import type { AccountOption } from '@/lib/accountLabel';
import { fmtMoneyExact } from '@/lib/format';
import { included, type PricedRow, type Review, type Selection } from '@/lib/importReview';
import { pnlTone } from '@/lib/outcomes';
import { fmtPrice } from '@/lib/priceFormat';
import { toISODate } from '@/lib/today';
import styles from './PasteImportModal.module.css';

const PAGE_SIZE = 25;

export interface ImportView {
  filter: 'all' | 'duplicates' | 'selected';
  page: number;
}

interface Props {
  region: RefObject<HTMLElement>;
  rows: PricedRow[];
  accounts: AccountOption[];
  review: Review;
  view: ImportView;
  onView: (view: ImportView) => void;
  selection: Selection;
  onSelection: (selection: Map<number, boolean>) => void;
  busy: boolean;
}

function feesText(value: number) {
  return fmtMoneyExact(value).replace(/^\+/, '');
}

function localTime(value: string | undefined, tradingDay: string) {
  if (!value) return '—';
  const time = new Date(value);
  const date = toISODate(time);
  const fraction = value.match(/\.\d+/)?.[0].replace(/0+$/, '').replace(/\.$/, '') ?? '';
  const clock = [time.getHours(), time.getMinutes(), time.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  return <time dateTime={value}>{date !== tradingDay && date + ' '}{clock}{fraction}</time>;
}

/** 濾鏡和頁碼只決定可見範圍，固定操作區跟實際送出的資料共用 review。 */
export function ReviewTotals({ review }: { review: Review }) {
  const { t } = useTranslation();
  const { pnl, fees, missingFees, legacy, selectedDuplicates } = review;
  return (
    <div role="group" aria-label={t('pasteImport.scope')} aria-live="polite" aria-atomic="true" className={styles.totals}>
      <span className={styles.scope}>{t('pasteImport.allPages')}</span>
      <div className={styles.metric}>
        <span>{t(legacy ? 'tradeForm.booked' : 'kpi.netpnl')}</span>
        <strong className={styles[pnlTone(pnl ?? 0)]}>{pnl == null ? '—' : fmtMoneyExact(pnl)}</strong>
      </div>
      <div className={styles.metric}>
        <span>{t(missingFees ? 'pasteImport.knownFees' : 'pasteImport.fees')}</span>
        <strong>{fees == null ? '—' : feesText(fees)}</strong>
      </div>
      {!!selectedDuplicates && (
        <span className={styles.caution}>{t('pasteImport.selectedDup', { count: selectedDuplicates })}</span>
      )}
    </div>
  );
}

function ImportLine({ row, account, checked, busy, onCheck }: {
  row: PricedRow;
  account?: string;
  checked: boolean;
  busy: boolean;
  onCheck: (checked: boolean) => void;
}) {
  const { t } = useTranslation();
  const { input, line, duplicate, instrument, pnl, charges, basis, source, gross } = row;
  return (
    <li className={styles.line} data-checked={checked}>
      <label className={styles.check}>
        <input type="checkbox" data-check checked={checked} disabled={busy} aria-label={t('pasteImport.include', { line })}
          onChange={(e) => onCheck(e.target.checked)} />
        <span>{t('pasteImport.lineId', { line })}</span>
      </label>
      <div className={styles.instrument}>
        <span className={styles.ticker}>{input.sym} × {input.qty}</span>
        <span>{t(input.side === 'Long' ? 'side.long' : 'side.short')}</span>
        {duplicate && <span className={styles.caution}>{t('pasteImport.duplicate')}</span>}
      </div>
      <div className={styles.trade}>
        <div className={styles.price}>{fmtPrice(input.entry, instrument)} → {fmtPrice(input.exit, instrument)}</div>
        <time dateTime={input.date}>{input.date}</time>
        {(input.openedAt || input.closedAt) && (
          <div>
            <span>{t('pasteImport.localTime')}</span>
            <div>{localTime(input.openedAt, input.date)} → {localTime(input.closedAt, input.date)}</div>
          </div>
        )}
      </div>
      <div className={styles.target}>
        <div>{source || t('pasteImport.noSource')}&nbsp;→</div>
        <span className={!account ? styles.caution : undefined}>{account ?? t('tradeForm.selectAccount')}</span>
      </div>
      <div className={styles.amount}>
        <strong className={styles[pnlTone(pnl)]}>{fmtMoneyExact(pnl)}</strong>
        <span>{t('pasteImport.' + basis)}</span>
        {gross != null && <span>{t('pasteImport.before', { amount: fmtMoneyExact(gross) })}</span>}
        <span>{charges == null ? t('pasteImport.feeMissing') : t('pasteImport.fees') + ' ' + feesText(charges)}</span>
      </div>
      {(!!input.tags.length || input.notes) && (
        <div className={styles.notes}>
          {input.tags.map((tag, index) => <TradeLabel key={index} id={tag} className={styles.tag} />)}
          {input.notes}
        </div>
      )}
    </li>
  );
}

export function ImportReview({ region, rows, accounts, review, view, onView, selection, onSelection, busy }: Props) {
  const { t } = useTranslation();
  const jump = useRef(false);
  const filtered = view.filter === 'selected' ? review.selected :
    view.filter === 'duplicates' ? rows.filter(({ duplicate }) => duplicate) : rows;
  const last = Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1);
  const page = Math.min(view.page, last);
  const start = page * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, filtered.length);
  const onPage = (next: number) => {
    jump.current = true;
    onView({ ...view, page: next });
  };

  useLayoutEffect(() => {
    if (!jump.current) return;
    jump.current = false;
    region.current?.focus({ preventScroll: true });
    region.current?.scrollIntoView({ block: 'start' });
  }, [region, view]);

  function toggle(row: PricedRow, checked: boolean) {
    const next = new Map(selection);
    // 重新勾回一般列不等於同意匯入復線後才發現的重複交易。
    if (checked && !row.duplicate) next.delete(row.line);
    else next.set(row.line, checked);
    onSelection(next);
    if (view.filter === 'selected' && !checked) {
      const following = Math.max(0, Math.ceil((filtered.length - 1) / PAGE_SIZE) - 1);
      if (page > following) onPage(following);
      else region.current?.focus({ preventScroll: true });
    }
  }

  const pager = { page, last, start, end, total: filtered.length, onPage };
  return (
    <>
      {!!review.duplicates && <p className={styles.hint}>{t('pasteImport.duplicates')}</p>}
      {!!review.legacy && <p className={styles.hint}>{t('tradeForm.legacy')}</p>}
      {!!review.missingFees && <p className={styles.hint}>{t('pasteImport.missing', { count: review.missingFees })}</p>}
      {!!review.estimated.length && (
        <p className={styles.caution}>{t('pasteImport.estimates', { symbols: review.estimated.join(', ') })}</p>
      )}
      {!!review.unmapped && <p className={styles.caution}>{t('pasteImport.unmapped', { count: review.unmapped })}</p>}
      <div className={styles.toolbar}>
        <SegmentedControl<ImportView['filter']> size="sm" label={t('pasteImport.view')} value={view.filter}
          options={[
            { key: 'all', icon: 'list', label: t('tradelog.filterAll') },
            { key: 'duplicates', icon: 'copy', label: t('pasteImport.filterDup') },
            { key: 'selected', icon: 'selectAll', label: t('pasteImport.filterSelected') },
          ]} onChange={(filter) => onView({ filter, page: 0 })} />
        <div className={styles.selectionButtons}>
          <ActionButton icon="close" label={t('pasteImport.clearAll')} disabled={busy || !review.selected.length}
            onClick={() => onSelection(new Map(rows.map(({ line }) => [line, false])))} />
          <ActionButton icon="reset" label={t('pasteImport.reset')} disabled={busy || !selection.size}
            onClick={() => onSelection(new Map())} />
        </div>
      </div>
      {(last > 0 || view.filter !== 'all') && <p className={styles.hint}>{t('pasteImport.filterHint')}</p>}
      <section className={styles.results} aria-label={t('pasteImport.view')} tabIndex={-1} ref={region}>
        <Pager {...pager} />
        {!filtered.length ? <p className={styles.empty}>{t('pasteImport.filterEmpty')}</p> : (
          <ul className={styles.rows}>
            {filtered.slice(start, end).map((row) => (
              <ImportLine key={row.line} row={row} busy={busy} checked={included(row, selection)}
                account={accounts.find(({ id }) => id === row.input.destinationAccountId)?.label}
                onCheck={(checked) => toggle(row, checked)} />
            ))}
          </ul>
        )}
        <Pager {...pager} announce={false} />
      </section>
    </>
  );
}
