import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dropdown } from '@/components/Dropdown/Dropdown';
import { Icon } from '@/components/Icon/Icon';
import { Modal } from '@/components/Modal/Modal';
import { useAccountLabels } from '@/features/settings/useAccountLabels';
import { toMetricsLang } from '@/i18n';
import { ETFS, etfName, etfSummary, twd } from '@/lib/etf';
import { fmtFullDate, fmtPct } from '@/lib/format';
import { pnlColor } from '@/lib/outcomes';
import { strategyLabel } from '@/lib/strategy';
import { useUiStore } from '@/store/uiStore';
import type { Trade } from '@/types/trade';
import { calculateInvestment } from './investment';
import styles from './InvestmentModal.module.css';

interface Props {
  editing: Trade | null;
  initialDate?: string | null;
  onClose: () => void;
}

export function InvestmentModal({ editing, initialDate, onClose }: Props) {
  const [showCalculator, setShowCalculator] = useState(!editing);
  if (editing && !showCalculator) {
    return <PurchaseDetails trade={editing} onClose={onClose} onCalculate={() => setShowCalculator(true)} />;
  }
  return <Calculator initialDate={initialDate} initialSymbol={editing?.sym} onClose={onClose} />;
}

function PurchaseDetails({ trade, onClose, onCalculate }: {
  trade: Trade; onClose: () => void; onCalculate: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const zh = lang === 'zh';
  const accounts = useAccountLabels();
  const openNotes = useUiStore(s => s.openJournalModal);
  const { cost, value, pnl, returnPct } = etfSummary([trade]);
  const subtitle = [fmtFullDate(trade.date, lang), accounts.get(trade.accountId)].filter(Boolean).join(' · ');
  return (
    <Modal open onClose={onClose} title={zh ? '買進明細' : 'Purchase details'} subtitle={subtitle}
      footer={<div className={styles.actions}>
        <button type="button" onClick={() => { onClose(); openNotes(trade, 'notes'); }}>
          <Icon name="notebook" size={18} />{t('tradelog.openJournal')}
        </button>
        <button type="button" className={styles.primary} onClick={onCalculate}>
          <Icon name="calculate" size={18} />{t('portfolio.preview')}
        </button>
      </div>}>
      <div className={styles.body}>
        <div className={styles.fund}>
          <strong>{trade.sym} · {etfName(trade.sym, lang)}</strong>
          <span>{trade.tags.map(id => strategyLabel(id, t)).join(' · ')}</span>
        </div>
        <dl className={styles.figures}>
          <dt>{zh ? '買進股數' : 'Shares purchased'}</dt><dd>{trade.qty.toLocaleString('en-US')}</dd>
          <dt>{zh ? '每股買價' : 'Purchase price per share'}</dt><dd>{twd(trade.entry, 2)}</dd>
          <dt>{zh ? '手續費' : 'Fee'}</dt><dd>{twd(trade.charges ?? 0, 2)}</dd>
          <dt>{zh ? '投入成本（含手續費）' : 'Cost including fee'}</dt><dd>{twd(cost, 2)}</dd>
        </dl>
        <dl className={styles.figures}>
          <dt>{zh ? '示意參考價' : 'Illustrative price'}</dt><dd>{twd(trade.exit, 2)}</dd>
          <dt>{zh ? '參考市值' : 'Estimated value'}</dt><dd>{twd(value, 2)}</dd>
          <dt>{zh ? '未實現損益' : 'Unrealized gain/loss'}</dt><dd style={{ color: pnlColor(pnl) }}>{twd(pnl, 2)}</dd>
          <dt>{zh ? '報酬率' : 'Return'}</dt><dd style={{ color: pnlColor(pnl) }}>{returnPct == null ? '—' : fmtPct(returnPct, 2)}</dd>
        </dl>
        {trade.notes && <p className={styles.note}>{trade.notes}</p>}
        <p>{zh ? '報酬率以未實現損益除以投入成本計算，未計入配息。' : 'Return is unrealized gain or loss divided by cost. Dividends are excluded.'}</p>
      </div>
    </Modal>
  );
}

function Calculator({ initialSymbol, initialDate, onClose }: Omit<Props, 'editing'> & { initialSymbol?: string }) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const zh = lang === 'zh';
  const [fund, setFund] = useState(() => ETFS.find(item => item.symbol === initialSymbol) ?? ETFS[0]);
  const [budget, setBudget] = useState('10000');
  const [price, setPrice] = useState(() => fund.price.toFixed(2));
  const errorId = useId();
  const budgetId = useId();
  const priceId = useId();
  const { invalidBudget, invalidPrice, estimate } = calculateInvestment(budget, price);
  const selectFund = (symbol: string) => {
    const next = ETFS.find(item => item.symbol === symbol);
    if (next) {
      setFund(next);
      setPrice(next.price.toFixed(2));
    }
  };
  return (
    <Modal open onClose={onClose} title={t('portfolio.preview')} width={480}
      subtitle={<>
        {initialDate && <>{fmtFullDate(initialDate, lang)} · </>}
        {zh ? '使用示意價格，試算結果不會寫入買進紀錄。' : 'Illustrative prices only. Estimates are never saved.'}
      </>}>
      <div className={styles.body}>
        <div className={styles.field}>
          <span>ETF</span>
          <Dropdown label="ETF" initialFocus value={fund.symbol} onChange={selectFund}
            options={ETFS.map(item => ({ value: item.symbol, label: item.symbol + ' · ' + item[lang] }))} />
        </div>
        <div className={styles.inputs}>
          <div className={styles.field}>
            <label htmlFor={budgetId}>{zh ? '投入預算' : 'Budget'}</label>
            <span className={styles.input}>
              <span aria-hidden="true">NT$</span>
              <input id={budgetId} type="text" inputMode="decimal" value={budget} autoComplete="off"
                aria-invalid={invalidBudget} aria-describedby={invalidBudget ? errorId : undefined}
                onChange={e => setBudget(e.target.value)} />
            </span>
          </div>
          <div className={styles.field}>
            <label htmlFor={priceId}>{zh ? '示意買價' : 'Price per share'}</label>
            <span className={styles.input}>
              <span aria-hidden="true">NT$</span>
              <input id={priceId} type="text" inputMode="decimal" value={price} autoComplete="off"
                aria-invalid={invalidPrice} aria-describedby={invalidPrice ? errorId : undefined}
                onChange={e => setPrice(e.target.value)} />
            </span>
          </div>
        </div>
        <div className={styles.presets}>
          {[3000, 5000, 10000].map(amount => (
            <button type="button" key={amount} aria-pressed={budget === String(amount)}
              aria-label={(zh ? '投入預算 ' : 'Budget ') + twd(amount)} onClick={() => setBudget(String(amount))}>
              {amount.toLocaleString('en-US')}
            </button>
          ))}
          <button type="button" className={styles.reset} onClick={() => setPrice(fund.price.toFixed(2))}>
            <Icon name="reset" size={16} />{zh ? '參考價' : 'Reference'} {twd(fund.price, 2)}
          </button>
        </div>
        <div className={styles.result} aria-live="polite" aria-atomic="true">
          {estimate ? <>
            <div className={styles.total}>
              <span>{zh ? '可買股數' : 'Shares you can buy'}</span>
              <strong>{estimate.shares.toLocaleString('en-US')}</strong>
            </div>
            <dl className={styles.figures}>
              <dt>{zh ? '手續費' : 'Fee'}</dt><dd>{twd(estimate.fee, 2)}</dd>
              <dt>{zh ? '預估成本' : 'Estimated cost'}</dt><dd>{twd(estimate.cost, 2)}</dd>
              <dt>{zh ? '剩餘預算' : 'Remaining budget'}</dt><dd>{twd(estimate.remaining, 2)}</dd>
            </dl>
            {!estimate.shares && <p>{zh ? '預算不足以買進一股並支付手續費。' : 'The budget does not cover one share plus the fee.'}</p>}
          </> : <p className={styles.error} id={errorId}>
            {zh ? '請輸入 0.01 到 9,999,999,999.99 之間的金額，最多兩位小數。' : 'Enter 0.01 to 9,999,999,999.99 with up to two decimal places.'}
          </p>}
        </div>
        <p>{zh ? '以整數股試算。每次買進計入 NT$1 示意手續費，未買進則不收費。' : 'Whole shares only. Each purchase includes an illustrative NT$1 fee. No fee applies for zero shares.'}</p>
      </div>
    </Modal>
  );
}
