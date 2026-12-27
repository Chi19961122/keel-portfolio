import { StatMark } from '@/components/StatMark/StatMark';
import { memo, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  ReferenceDot,
  XAxis,
  YAxis,
} from 'recharts';
import { PlotSlider } from '@/components/PlotSlider/PlotSlider';
import { ActionButton } from '@/components/Icon/ActionButton';
import { EquityHistoryDialog } from './EquityHistoryDialog';
import { pnlColor } from '@/lib/outcomes';
import { equitySeries, equityTickIndices, equityMoneyTicks, sampleEquity, type Kpis } from '@/lib/metrics';
import { fmtCompactMoney, fmtMoney, fmtMoneyExact, fmtSummary } from '@/lib/format';
import { useUiStore } from '@/store/uiStore';
import { toMetricsLang } from '@/i18n';
import styles from './EquityCurveCard.module.css';

export const EquityCurveCard = memo(function EquityCurveCard({ kpis }: { kpis: Kpis }) {
  const { t, i18n } = useTranslation();
  const [history, setHistory] = useState(false);
  const metricsLang = toMetricsLang(i18n.language);
  const showCents = useUiStore((s) => s.showCents);

  const { points, highIndex, lowIndex, high, low } = useMemo(
    () => equitySeries(kpis.orderedTrades, metricsLang),
    [kpis.orderedTrades, metricsLang],
  );
  const data = useMemo(() => sampleEquity(points), [points]);
  const ticks = useMemo(() => equityTickIndices(points), [points]);
  const amounts = equityMoneyTicks(low, high);

  // A4：equity 線一律石墨 accent（--chart-brand，單一系列的簽名色）；盈虧語意由上方 Stat 數字承載。
  const accent = 'var(--chart-brand)';
  // 抽樣只限繪線，滑動、鍵盤、圓點與明細使用完整交易序號及累計值。
  const [selection, setSelection] = useState<{ source: typeof points; i: number } | null>(null);
  const selected = points[selection?.source === points ? selection.i : points.length - 1];
  const identity = selected.trade ? `#${selected.i} · ${selected.trade.sym} · ${selected.date}` : t('kpi.periodStart');
  const cumulative = fmtMoneyExact(selected.value);
  const stops = [
    { icon: 'target', label: t('dashboard.current'), index: points.length - 1 },
    { icon: 'highest', label: t('dashboard.high'), index: highIndex },
    { icon: 'lowest', label: t('dashboard.low'), index: lowIndex },
  ] as const;

  return (
    <section className={styles.card} aria-label={t('dashboard.equityCurve')}>
      <div className={styles.header}>
        <div className={styles.title}>{t('dashboard.equity')}</div>
        <ActionButton icon="history" tone="soft" label={t('dashboard.equityHistory')}
          aria-haspopup="dialog" onClick={() => setHistory(true)} />
      </div>

      <div className={styles.stats}>
        {stops.map(({ icon, label, index }) => {
          const amount = points[index].value;
          return (
            <button key={icon} type="button" className={styles.stat} aria-pressed={selected.i === index}
              aria-label={`${label} · ${fmtMoneyExact(amount)}`}
              onClick={() => setSelection({ source: points, i: index })}>
              <StatMark icon={icon} label={label} />
              <span className={styles.statValue} style={{ color: pnlColor(amount) }}>{fmtSummary(amount, showCents)}</span>
            </button>
          );
        })}
      </div>

      <div className={styles.chart}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} accessibilityLayer={false} margin={{ top: 8, right: 24, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={accent} stopOpacity={0.28} />
                <stop offset="100%" stopColor={accent} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="var(--line)" vertical={false} />
            <XAxis
              dataKey="i"
              type="number"
              domain={['dataMin', 'dataMax']}
              ticks={ticks}
              tickFormatter={(v: number) => points[v]?.label ?? ''}
              tick={{ fill: 'var(--sub)', fontSize: 11, fontFamily: 'var(--font-mono)' }}
              axisLine={{ stroke: 'var(--line)' }}
              tickLine={false}
            />
            <YAxis
              width={62}
              ticks={amounts}
              domain={[amounts[0], amounts[amounts.length - 1]]}
              tickFormatter={(v: number) => Math.abs(v) >= 100000 ? fmtCompactMoney(v) : fmtMoney(v, 2)}
              tick={{ fill: 'var(--sub)', fontSize: 10.5, fontFamily: 'var(--font-mono)' }}
              axisLine={false}
              tickLine={false}
            />
            <ReferenceLine y={0} stroke="var(--line)" />
            <ReferenceLine x={selected.i} stroke={accent} strokeDasharray="3 4" />
            <Area
              type="monotone"
              dataKey="value"
              stroke={accent}
              strokeWidth={2}
              fill="url(#equityFill)"
              dot={false}
              activeDot={false}
              isAnimationActive={false}
            />
            <ReferenceDot x={selected.i} y={selected.value} ifOverflow="visible" r={7}
              stroke="var(--bg)" strokeWidth={2} fill="var(--sun)" />
          </AreaChart>
        </ResponsiveContainer>
        <PlotSlider left={70} right={24} value={selected.i} max={points.length - 1}
          label={t('dashboard.cumulativePnl')} text={`${identity} · ${cumulative}`}
          onChange={(i) => setSelection({ source: points, i })} />
      </div>
      <div className={styles.readout} aria-live="polite" aria-atomic="true">
        <span>{identity}</span>
        <data value={selected.value} aria-label={t('dashboard.cumulativePnl')} style={{ color: pnlColor(selected.value) }}>
          {cumulative}
        </data>
      </div>
      {data.length < points.length && (
        <p className={styles.note}>{t('dashboard.equitySample', { count: kpis.tradesCount })}</p>
      )}
      {history && <EquityHistoryDialog points={points} kpis={kpis} onClose={() => setHistory(false)} />}
    </section>
  );
});
