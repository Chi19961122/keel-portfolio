import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Kpis } from '@/lib/metrics';
import { pnlTone } from '@/lib/outcomes';
import { fmtSummary } from '@/lib/format';
import { useUiStore } from '@/store/uiStore';
import type { KpiCardVM } from '@/pages/dashboard/KpiCard';

/**
 * 由 KPI 數值組出六張 KPI 卡片的 view model。Dashboard 與 Reports 共用。
 */
export function useKpiCards(kpis: Kpis, onDrawdown?: () => void): KpiCardVM[] {
  const { t } = useTranslation();
  const showCents = useUiStore((s) => s.showCents);

  return useMemo<KpiCardVM[]>(() => {
    const { netPnl, winRate, profitFactor, avgWin, avgLoss, avgWL, maxDrawdown, balance, expectancy, currentStreak } = kpis;
    const hasData = kpis.tradesCount > 0;
    const streakText = currentStreak === 0 ? '0' : `${Math.abs(currentStreak)}${currentStreak > 0 ? 'W' : 'L'}`;
    return [
      {
        key: 'netpnl', caption: t(kpis.legacyPnlCount ? 'kpi.recorded' : 'kpi.net'),
        label: t(kpis.legacyPnlCount ? 'tradeForm.booked' : 'kpi.netpnl'),
        value: hasData ? fmtSummary(netPnl, showCents) : '—', valueColor: pnlTone(netPnl),
      },
      {
        key: 'winrate', icon: 'trophy', label: t('kpi.winrate'),
        value: hasData ? winRate.toFixed(1) + '%' : '—', valueColor: 'ink',
        ringFraction: hasData ? kpis.winsCount / kpis.tradesCount : undefined,
        neutralFraction: hasData ? kpis.breakEvenCount / kpis.tradesCount : undefined,
      },
      {
        key: 'pf', caption: 'PF', label: t('kpi.pf'), value: profitFactor?.toFixed(2) ?? '—', valueColor: 'ink',
        note: hasData && profitFactor === null ? t('kpi.noLosses') : undefined,
      },
      {
        key: 'avgwl', caption: 'W/L', label: t('kpi.avgwl'), value: avgWL != null ? avgWL.toFixed(1) + 'R' : '—', valueColor: 'ink',
        ringFraction: avgWin != null && avgLoss != null ? avgWin / (avgWin + avgLoss) : undefined,
        avgWinText: hasData ? avgWin != null ? fmtSummary(avgWin, showCents, 'average') : '—' : undefined,
        avgLossText: avgLoss != null ? fmtSummary(avgLoss, showCents, 'average') : '—',
        note: hasData && avgWin === null && avgLoss !== null ? t('kpi.noWins') : undefined,
      },
      {
        key: 'maxdd', caption: t('reports.shortMaxdd'), label: t('kpi.maxdd'), value: hasData ? fmtSummary(maxDrawdown, showCents) : '—', valueColor: pnlTone(maxDrawdown),
        ...(kpis.drawdown && onDrawdown ? { onClick: onDrawdown, actionHint: t('kpi.maxddHint') } : {}),
      },
      { key: 'balance', icon: 'wallet', label: t('kpi.balance'), value: fmtSummary(balance, showCents, 'balance'), valueColor: 'ink' },
      { key: 'expectancy', label: t('kpi.expectancy'), value: hasData ? fmtSummary(expectancy, showCents) : '—', valueColor: pnlTone(expectancy) },
      { key: 'streak', label: t('kpi.streak'), value: hasData ? streakText : '—', valueColor: pnlTone(currentStreak) },
    ];
  }, [kpis, t, onDrawdown, showCents]);
}
