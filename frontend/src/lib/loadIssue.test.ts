import { describe, expect, it, vi } from 'vitest';
import { loadIssue } from './loadIssue';

const ready = { isPaused: false, isError: false, isFetching: false, isLoading: false, refetch: vi.fn() };

describe('各區資料載入狀態', () => {
  it('沒有選取帳戶而停用、正常載入完成或背景更新都不當成錯誤', () => {
    expect(loadIssue({ trades: ready })).toBeNull();
    expect(loadIssue({ trades: { ...ready, isFetching: true } })).toBeNull();
  });

  it('離線等待與初次載入分開，不產生假的空狀態', () => {
    expect(loadIssue({ trades: ready, daily: { ...ready, isLoading: true } }))
      .toMatchObject({ kind: 'loading', names: ['daily'] });
    expect(loadIssue({ trades: { ...ready, isPaused: true } }))
      .toMatchObject({ kind: 'paused', names: ['trades'] });
  });

  it('一次只重試失敗來源，不動完成、離線和已在重試的資料', () => {
    const retry = vi.fn();
    const failed = { ...ready, isError: true, refetch: retry };
    const issue = loadIssue({
      trades: ready, daily: failed, notes: failed, paused: { ...failed, isPaused: true },
      retrying: { ...failed, isFetching: true },
    });
    expect(issue).toMatchObject({ kind: 'error', names: ['daily', 'notes'] });
    issue?.retry?.();
    expect(ready.refetch).not.toHaveBeenCalled();
    expect(retry).toHaveBeenCalledTimes(2);
    expect(loadIssue({ notes: { ...failed, isFetching: true } })?.kind).toBe('loading');
  });
});
