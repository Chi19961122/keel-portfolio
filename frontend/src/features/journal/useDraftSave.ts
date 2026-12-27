import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DailyDrafts } from './dailyDrafts';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { ApiStatusError, saveErrorMessage } from '@/lib/apiError';

/** 開窗時選擇外殼。跨過斷點時保留原 DOM、游標與尚未存好的草稿，尺寸仍由 CSS 調整。 */
export function useDraftSheet(): boolean {
  const [sheet] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 640px)').matches);
  return sheet ?? false;
}

interface Failure { error: string | null; forbidden: boolean }
export interface RetainedSave {
  stored: string;
  saved: boolean;
  failure: Failure | null;
}

type SaveStatus = 'idle' | 'editing' | 'saving' | 'saved' | 'error';

/**
 * 每次掛載只編輯一個日期或一筆交易（呼叫端以 key 區分）。
 * 比對已存指紋，不假定初始化一定會改變 state。相同草稿同時只送一個 PUT。
 */
export function useDraftSave(fingerprint: string, persist: () => Promise<unknown>) {
  const demo = useIsDemoAccount();
  const active = useContext(DailyDrafts)?.active;
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const recoveryRef = useRef<HTMLDivElement>(null);
  const stored = useRef('');
  const latest = useRef({ fingerprint, persist });
  const dirtyRef = useRef(false);
  const failure = useRef<Failure | null>(null);
  const recovering = useRef(false);
  const discarded = useRef(false);
  const pending = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const initialize = useCallback((original: string, exists: boolean, problem?: Failure | null) => {
    stored.current = original;
    if (problem) {
      failure.current = problem;
      recovering.current = true;
      setForbidden(problem.forbidden);
      setError(problem.error);
      setStatus('error');
    } else {
      setStatus(exists ? 'saved' : 'idle');
    }
    setReady(true);
  }, []);

  const cancelTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const save = useCallback((): Promise<boolean> => {
    cancelTimer();
    if (pending.current) return pending.current;
    if (!dirtyRef.current || discarded.current) return Promise.resolve(true);
    if (demo) return Promise.resolve(false);

    const flush = async () => {
      setStatus('saving');
      try {
        // 前一版尚未回應時繼續打字，接著寫入最新版本。舊回應不可放行關窗。
        while (dirtyRef.current) {
          const snapshot = latest.current;
          await snapshot.persist();
          if (discarded.current) return false;
          stored.current = snapshot.fingerprint;
          dirtyRef.current = latest.current.fingerprint !== stored.current;
        }
        cancelTimer();
        failure.current = null;
        setError(null);
        setForbidden(false);
        setStatus('saved');
        return true;
      } catch (err) {
        cancelTimer();
        failure.current = {
          error: saveErrorMessage(err),
          forbidden: err instanceof ApiStatusError && err.status === 403,
        };
        setForbidden(failure.current.forbidden);
        setError(failure.current.error);
        setStatus('error');
        return false;
      }
    };
    const request = flush();
    pending.current = request;
    void request.then(() => { pending.current = null; });
    return request;
  }, [cancelTimer, demo]);

  useLayoutEffect(() => {
    latest.current = { fingerprint, persist };
  }, [fingerprint, persist]);

  useLayoutEffect(() => {
    if (!ready || discarded.current) return;
    // 從其他日期回來，失敗的寫入仍須由本人重試或改寫。
    if (recovering.current) {
      recovering.current = false;
      dirtyRef.current = true;
      return;
    }
    // 儲存中若又改回原值，仍須等前一筆完成，再將使用者最新選擇寫回。
    const dirty = pending.current !== null || fingerprint !== stored.current;
    const wasDirty = dirtyRef.current;
    dirtyRef.current = dirty;
    failure.current = null;
    if (!dirty) {
      if (wasDirty) setStatus('saved');
      return;
    }
    if (!pending.current) setStatus('editing');
    if (!demo) timer.current = setTimeout(() => void save(), 700);
    return cancelTimer;
  }, [ready, fingerprint, demo, save, cancelTimer]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirtyRef.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      cancelTimer();
      if (dirtyRef.current && !failure.current && !demo) void save();
    };
  }, [cancelTimer, demo, save]);

  useEffect(() => {
    if (status === 'error') recoveryRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [status]);

  const requestClose = useCallback(() => {
    if ((failure.current || (demo && dirtyRef.current)) && !pending.current) {
      recoveryRef.current?.scrollIntoView?.({ block: 'nearest' });
      return Promise.resolve(false);
    }
    return save();
  }, [save, demo]);

  // 跳到其他日期時，由原編輯器把最後一版寫完。後來開啟的編輯器可等待同一個結果。
  const detach = useCallback((): Promise<RetainedSave> | null => {
    if (!dirtyRef.current || discarded.current) return null;
    const result = pending.current ?? (failure.current || demo ? Promise.resolve(false) : save());
    return result.then((saved) => ({ saved, stored: stored.current, failure: failure.current }));
  }, [demo, save]);

  const discard = useCallback(() => {
    cancelTimer();
    discarded.current = true;
    dirtyRef.current = false;
  }, [cancelTimer]);

  useLayoutEffect(() => {
    if (!active) return;
    const editor = { dirty: () => dirtyRef.current, discard };
    active.add(editor);
    return () => { active.delete(editor); };
  }, [active, discard]);

  return { initialize, ready, status, error, forbidden, demo, recoveryRef, save, requestClose, discard, detach };
}
