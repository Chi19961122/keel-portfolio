import { useEffect } from 'react';
import type { Trade } from '@/types/trade';
import { latestTradeMonthOffset } from '@/lib/calendarMonth';
import { useUiStore } from '@/store/uiStore';
import { monthOffsetFromKey } from '@/lib/route';

/**
 * 月曆預設月份：交易資料載入後，若本月沒有交易就跳到最近有交易的月份。
 * 只做一次，使用者手動切過月、或切換帳戶都不會再觸發。
 * Dashboard 與 Calendar 共用絕對月份，畫面呈現時才換算相對本月的偏移。
 * `trades` 傳 undefined 代表尚未載入完成。
 */
export function useAutoMonthOffset(trades: Trade[] | undefined, initialMonth?: string): number {
  const month = useUiStore((s) => s.calendarMonth);
  const resolveAutoMonthOffset = useUiStore((s) => s.resolveAutoMonthOffset);
  const selected = month ?? initialMonth;
  useEffect(() => {
    if (month || trades === undefined) return;
    resolveAutoMonthOffset(initialMonth ? monthOffsetFromKey(initialMonth) : latestTradeMonthOffset(trades));
  }, [month, initialMonth, trades, resolveAutoMonthOffset]);
  // 資料已到但尚未跑 effect 的第一幀也要指向同一個月，避免先誤讀今天的覆盤。
  return selected ? monthOffsetFromKey(selected) : trades ? latestTradeMonthOffset(trades) : 0;
}
