/** 只關心讀取狀態。未選帳戶而停用的查詢不算載入中。 */
interface Source {
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  isPaused: boolean;
  refetch: () => unknown;
}

export interface LoadIssue {
  kind: 'loading' | 'paused' | 'error';
  names: string[];
  retry?: () => void;
}

/** 合併一個區塊依賴的查詢，重試不觸碰成功的資料或重送進行中的請求。 */
export function loadIssue(sources: Record<string, Source>): LoadIssue | null {
  const entries = Object.entries(sources);
  const failed = entries.filter(([, q]) => q.isError && !q.isPaused && !q.isFetching);
  if (failed.length) {
    return {
      kind: 'error',
      names: failed.map(([name]) => name),
      retry: () => failed.forEach(([, q]) => { void q.refetch(); }),
    };
  }
  const paused = entries.filter(([, q]) => q.isPaused);
  if (paused.length) return { kind: 'paused', names: paused.map(([name]) => name) };
  const loading = entries.filter(([, q]) => q.isLoading || (q.isError && q.isFetching));
  return loading.length ? { kind: 'loading', names: loading.map(([name]) => name) } : null;
}
