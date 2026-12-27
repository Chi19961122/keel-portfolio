import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Icon } from '@/components/Icon/Icon';
import { Modal } from '@/components/Modal/Modal';
import { toMetricsLang } from '@/i18n';
import { buildDemoExample } from '@/lib/demoExample';
import { fmtBalance, fmtMoneyExact } from '@/lib/format';
import { addPnl, pnlColor } from '@/lib/outcomes';
import { toLocalTimeInput } from '@/lib/tradeForm';
import styles from './DemoExample.module.css';

interface Props {
  onClose: () => void;
  onPractice?: () => void;
}

function Amount({ value }: { value: number }) {
  return <strong className={styles.mono} style={{ color: pnlColor(value) }}>{fmtMoneyExact(value)}</strong>;
}

export function DemoExample({ onClose, onPractice }: Props) {
  const { t, i18n } = useTranslation();
  const lang = toMetricsLang(i18n.language);
  const { date, trades, journals, week, hourly, holding } = useMemo(() => buildDemoExample(lang), [lang]);
  const [step, setStep] = useState(0);
  const steps = [
    { icon: 'trades', label: t('dayPage.tradesHeading') },
    { icon: 'notebook', label: t('nav.journal') },
    { icon: 'calendar', label: t('dayPage.summaryHeading') },
    { icon: 'chart', label: t('reports.weekly') },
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
          <span className={styles.mono}>{last ? `${week.range.from} – ${week.range.to}` : date}</span>
          {step < 2 ? t('journal.dayTrades', { count: trades.length }) : <Amount value={week.netPnl} />}
        </div>
        {step < 2 && trades.map((trade, i) => (
          <div key={trade.id} className={styles.record}>
            <div className={styles.row}>
              <b>{t('example.contract', { symbol: trade.sym, count: trade.qty })}</b>
              <Amount value={trade.pnl} />
            </div>
            <div className={styles.detail}>
              <span>{toLocalTimeInput(trade.openedAt)} – {toLocalTimeInput(trade.closedAt)}</span>
              <span>{t('example.unit', { mins: trade.holdingMinutes })}</span>
            </div>
            {step === 0 ? (
              <>
                <div className={styles.mono}>{trade.entry.toLocaleString('en-US')} → {trade.exit.toLocaleString('en-US')}</div>
                <p className={styles.detail}>
                  {t('tradeForm.breakdown', {
                    gross: fmtMoneyExact(addPnl(trade.pnl, trade.charges ?? 0)),
                    fees: fmtBalance(trade.charges ?? 0, 2),
                  })}
                </p>
              </>
            ) : (
              <>
                <p>{t(i === 0 ? 'example.note1' : 'example.note2')}</p>
                <div className={styles.tags}>
                  {journals[i].emotions.map((emo) => <span key={emo}>{t(`example.${emo}`)}</span>)}
                  {journals[i].mistakes.filter((m) => m.checked).map(({ label }) => (
                    <span key={label}>{t(`example.${label}`)}</span>
                  ))}
                </div>
              </>
            )}
          </div>
        ))}
        {step >= 2 && (
          <div className={styles.record}>
            <div className={styles.row}>
              <span>{t('dayDetail.winRate')}</span>
              <b>{week.winRate}% · {t('journal.dayTrades', { count: week.tradesCount })}</b>
            </div>
            {step === 2 ? (
              <>
                <p>{t('example.review')}</p>
                <div className={styles.plan}>
                  <b>{t('example.tomorrow')}</b>
                  <p>{t('example.rule')}</p>
                </div>
              </>
            ) : (
              <>
                <div className={styles.row}>
                  <span>{t('reports.journalCoverage')}</span>
                  <b>{week.behavior.journalCount} / {week.tradesCount}</b>
                </div>
                <div className={styles.row}>
                  <span>{t('reports.avgHolding')}</span>
                  <b>{holding.avgText}</b>
                </div>
                <div className={styles.plan}>
                  <b>{t('example.timing')}</b>
                  {hourly.buckets.map(({ hour, pnl }) => (
                    <div key={hour} className={styles.row}>
                      <span className={styles.mono}>{String(hour).padStart(2, '0')}:00</span>
                      <Amount value={pnl} />
                    </div>
                  ))}
                </div>
              </>
            )}
            {week.behavior.mistakes.map(({ label, count, totalPnl }) => (
              <div key={label} className={styles.row}>
                <span>{t('example.discipline', { label: t(`example.${label}`), count })}</span>
                <Amount value={totalPnl} />
              </div>
            ))}
          </div>
        )}
        {last && onPractice && <p className={styles.detail}>{t('example.tryHint')}</p>}
      </section>
    </Modal>
  );
}
