import { FoldScale } from '@/components/SolDial/FoldScale';
import { SolAmount } from '@/components/SolDial/SolAmount';
import { StatMark } from '@/components/StatMark/StatMark';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/store/uiStore';
import { ActionButton } from '@/components/Icon/ActionButton';
import { Icon } from '@/components/Icon/Icon';
import { useAccountLabels } from '@/features/settings/useAccountLabels';
import { SegmentedControl } from '@/components/SegmentedControl/SegmentedControl';
import { useMonthSwipe } from '@/features/calendar/useMonthSwipe';
import { pnlTone } from '@/lib/outcomes';
import { parseISODate } from '@/lib/today';
import { useAllJournals } from '@/features/journal/useAllJournals';
import { toMetricsLang } from '@/i18n';
import { analyzeJournals, type Behavior, type JournalAnalysis, type JournalSummary } from '@/lib/behavior';
import { fmtSummary, fmtMoneyExact, fmtCompactMoney } from '@/lib/format';
import { buildReviewDays, buildWeeklyReport, latestWeekOffset, weekRange, weeklyReportMarkdown } from '@/lib/weeklyReport';
import type { Trade } from '@/types/trade';
import styles from './WeeklyReview.module.css';

const noJournals: JournalSummary[] = [];

interface ReviewPeriod {
  weekOffset: number;
  history: boolean;
}

/** 週回顧和行為分析使用同一份已選交易。展開歷史分析不改動週報與複製內容。 */
export function WeeklyReview({ trades, weekOffset, history, asOf, onChange }: ReviewPeriod & {
  trades: Trade[];
  asOf: string;
  onChange: (period: ReviewPeriod) => void;
}) {
  const { t, i18n } = useTranslation();
  const showCents = useUiStore((s) => s.showCents);
  const { data, isFetching, isPaused, isError, refetch } = useAllJournals();
  const journals = data ?? noJournals;
  const latest = useMemo(() => latestWeekOffset(trades, asOf), [trades, asOf]);
  const weekly = useMemo(() => buildWeeklyReport(trades, journals, weekRange(weekOffset, asOf)), [trades, journals, weekOffset, asOf]);
  const openDay = useUiStore((s) => s.openDayPage);
  const days = useMemo(() => buildReviewDays(trades, weekly.range.from), [trades, weekly.range.from]);
  const peak = Math.max(...days.map(({ amount }) => Math.abs(amount ?? 0)), .01);
  const dayLabel = useMemo(() => new Intl.DateTimeFormat(i18n.language, {
    weekday: toMetricsLang(i18n.language) === 'zh' ? 'narrow' : 'short',
  }), [i18n.language]);
  const analysis = useMemo(() => history ? analyzeJournals(trades, journals) : weekly, [history, trades, journals, weekly]);
  const { behavior } = analysis;
  const total = history ? trades.length : weekly.tradesCount;
  const ready = !isFetching && !isPaused && !isError;
  const reviewLabel = weekOffset === 0 ? t('reports.weekThis') : weekOffset === -1
    ? t('reports.weekLast') : t('reports.weeksAgo', { n: -weekOffset });

  const markWeeklyRead = useUiStore((s) => s.markWeeklyRead);
  useEffect(() => {
    if (weekOffset === -1 && ready) markWeeklyRead(weekly.range.from, weekly.accountIds);
  }, [weekOffset, weekly, ready, markWeeklyRead]);

  const selectWeek = (offset: number) => {
    onChange({ weekOffset: offset, history: false });
  };
  const swipe = useMonthSwipe((delta) => {
    if (weekOffset + delta <= 0) selectWeek(weekOffset + delta);
  });
  const net = weekly.tradesCount ? fmtSummary(weekly.netPnl, showCents) : '—';
  const jump = latest !== null && (
    <ActionButton icon="target" tone="soft" label={t('reports.latestWeek')} disabled={latest === weekOffset}
      onClick={() => selectWeek(latest)} />
  );

  return (
    <section className={styles.review} aria-label={t('reports.weekly')}>
      <div className={styles.header}>
        <div className={styles.weekNav}>
          <ActionButton icon="chevronLeft" label={t('reports.prevWeek')} onClick={() => selectWeek(weekOffset - 1)} />
          <h2 className={styles.dates} aria-live="polite">
            <span className="sr-only">{t('reports.weekly')}</span>
            <strong><Icon name="calendar" size={18} hint={t('reports.weekly')} /> {reviewLabel}</strong>
            <span className="mono">
              <time dateTime={weekly.range.from}>{weekly.range.from}</time> – <time dateTime={weekly.range.to}>{weekly.range.to}</time>
            </span>
          </h2>
          <ActionButton icon="chevronRight" label={t('reports.nextWeek')} disabled={weekOffset >= 0}
            onClick={() => selectWeek(weekOffset + 1)} />
        </div>
        {jump}
      </div>
      <div role="group" aria-label={t('reports.dailyPnl')} className={styles.days} {...swipe}>
        {days.map(({ date, amount, count }) => {
          const money = amount === null ? null : fmtMoneyExact(amount);
          const compact = amount === null ? '' : fmtCompactMoney(amount, showCents);
          return (
            <button key={date} type="button" className={styles.day} data-date={date}
              data-return-focus={`review-${date}`}
              aria-label={[date, t('tradelog.countTrades', { count }), money].filter(Boolean).join(' · ')}
              data-tone={amount === null ? undefined : pnlTone(amount)} aria-current={date === asOf ? 'date' : undefined}
              onClick={() => openDay(date)}>
              <time dateTime={date}>
                <span>{dayLabel.format(parseISODate(date))}</span>
                <b>{Number(date.slice(8))}</b>
              </time>
              <span aria-hidden="true" className={styles.crease}>
                {amount !== null && (
                  <i data-side={Math.sign(amount)}>
                    {amount !== 0 && <FoldScale value={amount} maximum={peak} vertical active={date === asOf} />}
                  </i>
                )}
              </span>
              {amount !== null && <data value={amount}>{money}</data>}
              <span className={styles.sign} aria-hidden="true" data-long={compact.length > 5 || undefined}>{compact}</span>
            </button>
          );
        })}
      </div>

      <dl className={styles.metrics}>
        <div>
          <dt data-hint={t('reports.colTrades')}><Icon name="trades" /><span className="sr-only">{t('reports.colTrades')}</span></dt>
          <dd>{weekly.tradesCount}</dd>
        </div>
        <div>
          <dt>{t(weekly.hasLegacyPnl ? 'kpi.recorded' : 'kpi.net')}</dt>
          <dd className={tone(weekly.netPnl)}>
            <data value={weekly.tradesCount ? weekly.netPnl : ''} style={{ '--length': net.length } as CSSProperties}>
              <SolAmount text={net} />
            </data>
          </dd>
        </div>
        <div>
          <dt><StatMark icon="trophy" label={t('kpi.winrate')} /></dt>
          <dd>{weekly.tradesCount ? `${weekly.winRate}%` : '—'}</dd>
          {weekly.breakEvenCount > 0 && <dd className={styles.flat}>{t('kpi.flatCount', { count: weekly.breakEvenCount })}</dd>}
        </div>
      </dl>
      <div className={styles.summary}>
        <div className={styles.extremes}>
          {!weekly.tradesCount && <span>{t('reports.weeklyEmpty')}</span>}
          {weekly.bestTrade && <TradeValue rank="highest" trade={weekly.bestTrade} />}
          {weekly.worstTrade && weekly.worstTrade.id !== weekly.bestTrade?.id &&
            <TradeValue rank="lowest" trade={weekly.worstTrade} />}
        </div>
        {ready && weekly.tradesCount > 0 && <CopyReview text={weeklyReportMarkdown(weekly, toMetricsLang(i18n.language))} />}
      </div>
      {isPaused ? (
        <div role="status" className={styles.empty}>{t('state.source_paused', { names: t('state.journals') })}</div>
      ) : isError ? (
        <div role="alert" className={styles.empty}>
          {t('reports.journalError')}
          <ActionButton icon="retry" label={t('state.retry')} onClick={() => void refetch()} />
        </div>
      ) : isFetching && !data ? <div role="status" className={styles.empty}>{t('state.loading')}</div> : (
        <div className={styles.behavior} aria-busy={isFetching}>
          <div className={styles.header}>
            <h3 className="sr-only">{t('reports.behaviorTitle')} · {t('reports.journalCoverage')}</h3>
            <JournalProgress analysis={analysis} total={total} refreshing={isFetching} />
            <SegmentedControl<'week' | 'all'> label={t('reports.behaviorPeriod')} size="sm"
              value={history ? 'all' : 'week'}
              onChange={(period) => onChange({ weekOffset, history: period === 'all' })}
              options={[
                { key: 'week', mark: 'W', label: t('reports.weekView') },
                { key: 'all', icon: 'infinity', label: t('reports.allTime') },
              ]} />
          </div>
          {behavior.journalCount > 0 && <BehaviorDetails behavior={behavior} total={total} />}
        </div>
      )}
    </section>
  );
}

function JournalProgress({ analysis, total, refreshing }: {
  analysis: JournalAnalysis;
  refreshing: boolean;
  total: number;
}) {
  const { t } = useTranslation();
  const accounts = useAccountLabels();
  const open = useUiStore((s) => s.openJournalModal);
  const { behavior, journalTarget: trade } = analysis;
  const progress = `${behavior.journalCount} / ${total}`;
  if (!trade) return (
    <span className={styles.none}>
      <StatMark icon="notebook" label={t('reports.journalNone')}>—</StatMark>
    </span>
  );
  const done = behavior.journalCount === total;
  const label = t(done ? 'reports.readLatest' : 'reports.writeNext');
  // 儲存後重抓清單時保留原按鈕供對話框歸還焦點。更新完才可開下一筆。
  return (
    <button type="button" className={styles.progress} data-complete={done || undefined}
      aria-disabled={refreshing || undefined} aria-busy={refreshing}
      aria-label={refreshing ? t('state.loading') : [label, progress, trade.date, trade.sym, fmtMoneyExact(trade.pnl)].join(' · ')}
      aria-description={refreshing ? undefined : accounts.get(trade.accountId)}
      onClick={() => { if (!refreshing) open(trade, 'notes'); }}>
      <Icon name={done ? 'checkCircle' : 'notebook'} size={18} />
      <strong>{progress}</strong>
      <time dateTime={trade.date}>{trade.date.slice(5).replace('-', '/')}</time>
      <span>{trade.sym}</span>
      <Icon name={refreshing ? 'spinner' : done ? 'chevronRight' : 'pencil'} size={16} />
    </button>
  );
}

function tone(n: number) {
  return n > 0 ? styles.positive : n < 0 ? styles.negative : undefined;
}

function TradeValue({ rank, trade }: { rank: 'highest' | 'lowest'; trade: Trade }) {
  const { t } = useTranslation();
  const account = useAccountLabels().get(trade.accountId);
  const open = useUiStore((s) => s.openJournalModal);
  const label = t(rank === 'highest' ? 'reports.weeklyBest' : 'reports.weeklyWorst');
  const amount = fmtMoneyExact(trade.pnl);
  return (
    <button type="button" className={styles.trade}
      aria-label={[label, trade.sym, amount, t('tradelog.openJournal')].join(' · ')}
      aria-description={[trade.date, account, t(trade.side === 'Long' ? 'side.long' : 'side.short')].filter(Boolean).join(' · ')}
      onClick={() => open(trade, 'notes')}>
      <Icon name={rank} size={17} />
      <strong>{trade.sym}</strong>
      <data className={tone(trade.pnl)} value={trade.pnl}>{amount}</data>
      <Icon name="pencil" size={16} />
    </button>
  );
}

/** 權限拒絕或無剪貼簿 API 時改成可選取文字，切週或切帳戶不延用上次複製的狀態。 */
function CopyReview({ text }: { text: string }) {
  const { t } = useTranslation();
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);
  const current = result?.text === text ? result : null;
  useEffect(() => {
    if (!result?.ok) return;
    const timer = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(timer);
  }, [result]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult({ text, ok: true });
    } catch {
      setResult({ text, ok: false });
    }
  };

  return (
    <>
      <ActionButton icon={current?.ok ? 'check' : 'copy'} tone={current?.ok ? 'primary' : 'soft'}
        label={t(current?.ok ? 'reports.weeklyCopied' : 'reports.weeklyCopy')} aria-live="polite" onClick={copy} />
      {current && !current.ok && (
        <label className={styles.manualCopy}>
          <span role="status">{t('reports.copyUnavailable')}</span>
          <textarea autoFocus readOnly rows={5} onFocus={(e) => e.currentTarget.select()} value={text} />
        </label>
      )}
    </>
  );
}

/** 長條顯示平均損益，數值欄也能直接用鍵盤和讀屏工具查核。 */
function BehaviorDetails({ behavior, total }: { behavior: Behavior; total: number }) {
  const { t } = useTranslation();
  const max = Math.max(...behavior.emotions.map((e) => Math.abs(e.avgPnl)), 1);
  return (
    <div className={styles.columns}>
      <section aria-label={t('reports.emotionPerf')}>
        <div className={styles.header}>
          <h4>{t('reports.emotionPerf')}</h4>
          <span>{t('reports.journalSample', { n: behavior.emotionCount, total })}</span>
        </div>
        {!behavior.emotions.length ? <p className={styles.none}>{t('reports.emotionEmpty')}</p> : (
          <table className={styles.samples}>
            <thead>
              <tr><th>{t('reports.weeklyEmotions')}</th><th>{t('reports.averageShort')}</th><th>{t('reports.colTotalPnl')}</th></tr>
            </thead>
            <tbody>
              {behavior.emotions.map((item) => (
                <tr key={item.emotion}>
                  <th scope="row">{item.emotion} ×{item.count}</th>
                  <td className={item.count < 3 ? styles.small : tone(item.avgPnl)}>
                    <span>{fmtMoneyExact(item.avgPnl)}</span>
                    <span aria-hidden="true" className={styles.bar} style={{ width: `${Math.abs(item.avgPnl) / max * 100}%` }} />
                  </td>
                  <td>{fmtMoneyExact(item.totalPnl)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section aria-label={t('reports.mistakeCost')}>
        <div className={styles.header}>
          <h4>{t('reports.mistakeCost')}</h4>
          <span>{t('reports.journalSample', { n: behavior.mistakeCount, total })}</span>
        </div>
        {!behavior.mistakes.length ? <p className={styles.none}>{t('reports.mistakeEmpty')}</p> : (
          <table className={styles.samples}>
            <thead>
              <tr><th>{t('reports.colMistake')}</th><th>{t('reports.colTimes')}</th><th>{t('reports.colTotalPnl')}</th></tr>
            </thead>
            <tbody>
              {behavior.mistakes.map((item) => (
                <tr key={item.label}>
                  <th scope="row">{item.label}</th>
                  <td>{item.count}</td>
                  <td className={item.count < 3 ? styles.small : tone(item.totalPnl)}>{fmtMoneyExact(item.totalPnl)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {(behavior.emotions.some((e) => e.count < 3) || behavior.mistakes.some((m) => m.count < 3)) && (
        <span className={styles.sampleNote}>{t('reports.smallSample')}</span>
      )}
    </div>
  );
}
