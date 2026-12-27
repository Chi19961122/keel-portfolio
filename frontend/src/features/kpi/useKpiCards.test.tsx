// @vitest-environment jsdom
import { act, render, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@/i18n';
import { makeTrade } from '@/test/factories';
import { computeKpis } from '@/lib/metrics';
import { DonutRing } from '@/components/DonutRing/DonutRing';
import { useKpiCards } from './useKpiCards';
import { useUiStore } from '@/store/uiStore';

function cards(values: number[]) {
  const kpis = computeKpis(values.map((pnl) => makeTrade({ pnl })), [{ planSize: 50000 }]);
  const { result } = renderHook(() => useKpiCards(kpis));
  return Object.fromEntries(result.current.map((c) => [c.key, c]));
}

describe('儀表板與報表的 KPI', () => {
  it('切換顯示到分時同步損益、回撤、平均值和餘額，保留原本分數', () => {
    const values = [100.20, -50.01];
    const initial = cards(values);
    expect(initial.netpnl.value).toBe('+$50');
    act(() => useUiStore.getState().toggleCents());
    try {
      const cents = cards(values);
      expect(cents.netpnl.value).toBe('+$50.19');
      expect(cents.avgwl).toMatchObject({ avgWinText: '$100.20', avgLossText: '$50.01' });
      expect(cents.expectancy.value).toBe('+$25.10');
      expect(cents.balance.value).toBe('$50,050.19');
      expect(cents.maxdd.value).toBe('-$50.01');
      expect(cents.pf.value).toBe(initial.pf.value);
    } finally {
      act(() => useUiStore.getState().toggleCents());
    }
  });
  it('沒有交易時，期間欄位用破折號，無分母不畫圓環，帳戶本金仍存在', () => {
    const data = cards([]);
    for (const key of ['winrate', 'pf', 'avgwl', 'netpnl', 'maxdd', 'streak', 'expectancy']) {
      expect(data[key].value).toBe('—');
      expect(data[key].ringFraction).toBeUndefined();
    }
    expect(data.balance.value).toBe('$50,000');
  });

  it('全勝、全敗、持平三者可辨，不為缺少分母的項目製造 0', () => {
    expect(cards([20, 31]).pf).toMatchObject({ value: '—', note: 'No losses' });
    expect(cards([-1, -1]).pf.value).toBe('0.00');
    const data = cards([0]);
    expect(data.winrate).toMatchObject({ value: '0.0%', neutralFraction: 1 });
    expect(data.netpnl.valueColor).toBe('ink');
    expect(data.netpnl.value).not.toBe('—');
    expect(data.maxdd.valueColor).toBe('ink');
    expect(data.streak.value).toBe('0');
  });

  it('全勝不留紅點，全部持平時不繪勝敗色', () => {
    const { container, rerender } = render(<DonutRing fraction={1} />);
    expect(container.querySelectorAll('circle')).toHaveLength(1);
    expect(container.querySelector('circle')?.getAttribute('stroke')).toBe('var(--chart-green)');
    rerender(<DonutRing fraction={0} neutralFraction={1} />);
    expect(container.querySelectorAll('circle')).toHaveLength(1);
    expect(container.querySelector('circle')?.getAttribute('stroke')).toBe('var(--line-strong)');
  });
});
