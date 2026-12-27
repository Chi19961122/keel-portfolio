import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';

// 每個分頁以獨立的常數作為初始狀態及識別，搜尋字詞只留在已登入的當前分頁。
const ListContext = createContext<Map<object, object> | null>(null);

export function ListScope({ children }: { children: ReactNode }) {
  const [lists] = useState(() => new Map<object, object>());
  return <ListContext.Provider value={lists}>{children}</ListContext.Provider>;
}

/** 進入明細會卸載清單，只暫存查詢條件與位置。交易和筆記仍從當前帳戶重新讀取。 */
export function useListState<T extends object>(initial: T) {
  const lists = useContext(ListContext);
  const [state, setState] = useState<T>(() => (lists?.get(initial) as T | undefined) ?? initial);
  useLayoutEffect(() => {
    lists?.set(initial, state);
  }, [initial, lists, state]);
  const update = (patch: Partial<T>) => setState((prev) => ({ ...prev, ...patch }));
  return [state, update, setState] as const;
}
