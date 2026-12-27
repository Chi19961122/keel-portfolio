import { useState } from 'react';
import { Pager } from '@/components/Pager/Pager';

const PAGE_SIZE = 25;

/** 明細彈窗共用的半開區間。保留焦點以便連續翻頁，頁數變少時收回到最後一頁。 */
export function useTradePage(total: number) {
  const [selected, setSelected] = useState(0);
  const last = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const page = Math.min(selected, last);
  const start = page * PAGE_SIZE;
  const end = Math.min(start + PAGE_SIZE, total);
  const pager = last > 0 && (
    <Pager page={page} last={last} start={start} end={end} total={total} onPage={setSelected} />
  );
  return { start, end, pager };
}
