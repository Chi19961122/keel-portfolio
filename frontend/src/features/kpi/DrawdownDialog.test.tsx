// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import '@/i18n';
import { makeTrade } from '@/test/factories';
import { computeKpis } from '@/lib/metrics';
import { DrawdownDialog } from './DrawdownDialog';
import { useKpiCards } from './useKpiCards';

afterEach(cleanup);

describe('最大回撤查看明細', () => {
  it('一分虧損能開啟，沒有下跌時不留空操作', () => {
    const open = vi.fn();
    const { result, rerender } = renderHook((pnl: number) =>
      useKpiCards(computeKpis([makeTrade({ pnl })], []), open).find((card) => card.key === 'maxdd'),
    { initialProps: -0.01 });
    expect(result.current).toMatchObject({ value: '-$0.01', onClick: open });
    rerender(0);
    expect(result.current?.onClick).toBeUndefined();
    expect(result.current?.actionHint).toBeUndefined();
  });

  it('期初虧損延續超過一頁時，新增列接續前一頁的金額與鍵盤焦點', () => {
    const kpis = computeKpis(Array.from({ length: 52 }, (_, i) =>
      makeTrade({ id: String(i), pnl: -0.01 })), []);
    render(<DrawdownDialog details={kpis.drawdown!} worstDay={kpis.worstDay}
      estimated={kpis.orderEstimated} onClose={vi.fn()} />);
    expect(screen.getByText('Start of period')).toBeTruthy();
    expect(screen.getByText(/estimated order/)).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(50);
    const more = screen.getByRole('button', { name: /Show more trades/ });
    more.focus();
    fireEvent.click(more);
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(52);
    expect(rows[51].textContent).toContain('-$0.52');
    expect(document.activeElement).toBe(rows[50]);
  });
});
