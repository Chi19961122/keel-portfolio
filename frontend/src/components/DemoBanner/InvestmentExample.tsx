import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Icon } from '@/components/Icon/Icon';
import { Modal } from '@/components/Modal/Modal';
import { toMetricsLang } from '@/i18n';
import { etfName, etfSummary, twd, ETFS } from '@/lib/etf';
import styles from './DemoExample.module.css';

interface Props {
  onClose: () => void;
  onPractice?: () => void;
}

export function InvestmentExample({ onClose, onPractice }: Props) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const zh = lang === 'zh';
  const [step, setStep] = useState(0);
  const fund = ETFS[0];
  const lots = [65, 60].map(entry => ({ entry, qty: 100, exit: fund.price, charges: 1 }));
  const total = etfSummary(lots);
  const steps = [
    { icon: 'trades', label: zh ? '第一次買進' : 'First purchase' },
    { icon: 'calendar', label: zh ? '第二次買進' : 'Second purchase' },
    { icon: 'chart', label: zh ? '持有部位' : 'Holdings' },
    { icon: 'notebook', label: zh ? '寫下心得' : 'A journal entry' },
  ] as const;
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const goTo = (index: number) => {
    setStep(index);
    buttons.current[index]?.focus();
  };
  const last = step === steps.length - 1;
  const footer = (
    <div className={styles.actions}>
      <span className={styles.progress}>{step + 1} / {steps.length}</span>
      {step > 0 && <ActionButton icon="chevronLeft" label={t('example.previous')} onClick={() => goTo(step - 1)} />}
      <ActionButton
        tone="primary"
        icon={last ? (onPractice ? 'pencil' : 'check') : 'chevronRight'}
        label={last ? (onPractice ? t('example.practice') : t('shell.done')) : t('example.next')}
        onClick={last ? onPractice ?? onClose : () => goTo(step + 1)}
      />
    </div>
  );

  return (
    <Modal open onClose={onClose} width={568} title={t('example.title')} subtitle={t('example.intro')} footer={footer} stickyFooter>
      <div className={styles.steps} role="group" aria-label={t('example.steps')}>
        {steps.map(({ icon, label }, i) => (
          <button
            type="button"
            key={icon}
            aria-label={label}
            ref={(el) => { buttons.current[i] = el; }}
            aria-current={i === step ? 'step' : undefined}
            onClick={() => goTo(i)}
          >
            <Icon name={icon} size={20} />
          </button>
        ))}
      </div>
      <section className={styles.content} aria-label={steps[step].label} aria-live="polite">
        <div className={styles.heading}>
          <span>{fund.symbol} · {etfName(fund.symbol, lang)}</span>
          <strong>{steps[step].label}</strong>
        </div>
        {step < 2 && <>
          {lots.slice(0, step + 1).map((lot, i) =>
            <div className={styles.record} key={lot.entry}>
              <div className={styles.row}>
                <b>{steps[i].label}</b>
                <strong>{twd(etfSummary([lot]).cost)}</strong>
              </div>
              <span className={styles.detail}>
                {twd(lot.entry, 2)} × {lot.qty}{zh ? ' 股' : ' shares'} + {twd(lot.charges)} {zh ? '手續費' : 'fee'}
              </span>
            </div>
          )}
          <p className={styles.plan}>{step === 0
            ? zh ? '在日輪上選一天，就能回看那天的買進紀錄。日曆上的投入金額已包含手續費。'
              : 'Pick a day on the dial to revisit a purchase. The calendar includes its fee in the contribution.'
            : zh ? '兩次共買進 200 股，把兩筆成本相加，再除以持有股數。'
              : 'Add the two costs, then divide by the 200 shares held.'}</p>
        </>}
        {step === 2 && <div className={styles.record}>
          <div className={styles.row}>
            <b>{zh ? '每股平均成本' : 'Average cost per share'}</b>
            <strong>{twd(total.cost, 2)} ÷ {total.shares} = {twd(total.cost / total.shares, 2)}</strong>
          </div>
          <div className={styles.row}>
            <b>{zh ? '參考市值' : 'Estimated value'}</b>
            <strong>{twd(fund.price, 2)} × {total.shares} = {twd(total.value)}</strong>
          </div>
          <div className={styles.row}>
            <b>{zh ? '未實現損益' : 'Unrealized gain'}</b>
            <strong>{twd(total.pnl)} ({total.returnPct?.toFixed(2)}%)</strong>
          </div>
          <p className={styles.plan}>{zh ? '所有股數都還持有。損益採固定示意價估算，未計入配息或稅負。'
            : 'Both purchases are still held. The estimate uses a fixed sample price and excludes dividends and taxes.'}</p>
        </div>}
        {last && <>
          <div className={styles.plan}>
            <b>{zh ? '這個月的筆記' : 'This month’s note'}</b>
            <p>{zh ? '每次買進都留下了預算餘額。下個月先核對累積的零頭，再決定要多買幾股。'
              : 'Both purchases left a little cash. Next month, I’ll check that balance before deciding how many more shares to buy.'}</p>
          </div>
          <p>{t('journal.practice')}</p>
        </>}
      </section>
    </Modal>
  );
}
