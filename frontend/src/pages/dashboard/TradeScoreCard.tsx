import { StatMark } from '@/components/StatMark/StatMark';
import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from 'recharts';
import { buildRadarAxes, tradeScore, type Kpis } from '@/lib/metrics';
import { toMetricsLang } from '@/i18n';
import { Icon } from '@/components/Icon/Icon';
import styles from './TradeScoreCard.module.css';

export const TradeScoreCard = memo(function TradeScoreCard({ kpis }: { kpis: Kpis }) {
  const { t, i18n } = useTranslation();
  const metricsLang = toMetricsLang(i18n.language);

  const axes = useMemo(() => buildRadarAxes(kpis, metricsLang)
    .map((axis) => ({
      ...axis,
      label: t(`dashboard.axes.${axis.label}`),
      tick: t(`dashboard.shortAxes.${axis.label}`),
    })), [kpis, metricsLang, t]);
  const score = useMemo(() => tradeScore(axes), [axes]);
  const data = axes.filter((a) => a.score !== null);

  if (score === null) {
    return (
      <div className={styles.card}>
        <div className={styles.heading}>
          <h2 className={styles.title} aria-label={t('dashboard.tradeScore')}>{t('dashboard.score')}</h2>
          <span className={styles.scoreValue}>—</span>
        </div>
        <dl className={styles.emptyAxes}>
          {axes.map(axis => <div key={axis.label}><dt>{axis.label}</dt><dd>—</dd></div>)}
        </dl>
        <div className={styles.caption}>{t(kpis.tradesCount ? 'dashboard.tradeScoreFlat' : 'dashboard.tradeScoreEmpty')}</div>
      </div>
    );
  }

  return (
    <div className={styles.card}>
      <div className={styles.heading}>
        <h2 className={styles.title} aria-label={t('dashboard.tradeScore')}>{t('dashboard.score')}</h2>
        <div className={styles.scoreValue}>{score.toFixed(1)}<small> / 100</small></div>
      </div>

      <div className={styles.chart} aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={data} outerRadius="66%" accessibilityLayer={false}>
            <PolarGrid stroke="var(--radar-line)" />
            <PolarAngleAxis
              dataKey="tick"
              tick={{ fill: 'var(--sub)', fontSize: 10.5, fontWeight: 600 }}
            />
            <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
            <Radar
              dataKey="score"
              stroke="var(--brand)"
              strokeWidth={2}
              fill="var(--radar-fill)"
              fillOpacity={1}
              isAnimationActive={false}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>

      <div className={styles.gradientBar}>
        <div className={styles.marker} style={{ left: `${Math.max(0, Math.min(100, score))}%` }} />
      </div>
      <div className={styles.caption}>
        <StatMark icon="chart" label={t('dashboard.tradeScoreCaption', { n: data.length, total: axes.length })}>
          {data.length} / {axes.length}
        </StatMark>
      </div>
      <details className={styles.details}>
        <summary aria-label={t('dashboard.scoreDetails')}><Icon name="list" size={20} /><Icon name="chevronDown" size={15} /></summary>
        <dl>
          {axes.map((axis) => (
            <div key={axis.label}>
              <dt>{axis.label} · <strong className="mono">{axis.raw}</strong></dt>
              <dd>
                <span>{axis.desc}</span>
                <span className="mono">
                  {axis.score === null ? t('dashboard.unscored') : `${axis.score.toFixed(1)} / 100`}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
});
