import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dailySummaryContentKey } from '@/lib/dailySummary';
import { sanitizeNotes } from '@/lib/sanitizeNotes';
import { useToastStore } from '@/store/toastStore';
import { useDailySummary } from './useDailySummary';
import { useDailySummaryMutation } from './useDailySummaryMutation';
import { useDraftSave } from './useDraftSave';
import { DailyDrafts, type DailyDraft } from './dailyDrafts';

/** 呼叫端以日期作 key。帳戶篩選不屬於每日總結的識別，切換帳戶仍保留原稿。 */
export function useDailyDraft(date: string) {
  const book = useContext(DailyDrafts)?.book;
  const { t } = useTranslation();
  const [mood, setMood] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const mutation = useDailySummaryMutation();
  const draft = useDraftSave(dailySummaryContentKey(mood, notes),
    () => mutation.mutateAsync({ date, mood, notes: notes || null }));
  const { initialize, ready, demo, detach, discard } = draft;
  const { data: stored, isFetched, isFetching, isPaused, isError, refetch } =
    useDailySummary(date, !ready && !book?.has(date));

  // 等編輯器實際接手內容後才移除原稿。排程回填後若立刻切日，
  // React 可能略過這次更新，尚未掛載的編輯內容也不會觸發 detach。
  const restoring = useRef<DailyDraft>();
  useLayoutEffect(() => {
    if (!ready || !restoring.current) return;
    if (book?.get(date) === restoring.current) book.delete(date);
    restoring.current = undefined;
  }, [book, date, ready]);

  const latest = useRef({ mood, notes, t });
  useLayoutEffect(() => {
    latest.current = { mood, notes, t };
  }, [mood, notes, t]);

  // 在下一個畫面開始讀取前交接。每次只留最新的一版，已完成的請求不保留內容。
  useLayoutEffect(() => () => {
    if (!book) return;
    const result = detach();
    if (!result) return;
    const entry = { notes: latest.current.notes, mood: latest.current.mood, result, discard };
    book.set(date, entry);
    void result.then(({ saved }) => {
      if (book.get(date) !== entry) return;
      if (saved) book.delete(date);
      else if (!demo) useToastStore.getState().show(latest.current.t('journal.retainedDaily', { date }));
    });
  }, [book, date, demo, detach, discard]);

  useEffect(() => {
    if (ready) return;
    const held = book?.get(date);
    if (held) {
      let active = true;
      void held.result.then(({ stored: original, failure }) => {
        if (!active) return;
        restoring.current = held;
        setMood(held.mood);
        setNotes(held.notes);
        initialize(original, true, failure);
      });
      return () => { active = false; };
    }

    // 不用舊快取提早解鎖，開始編輯後也不讓背景重讀蓋過草稿。
    if (!isFetched || isFetching || isPaused || isError) return;
    const clean = sanitizeNotes(stored?.notes);
    const original = stored?.mood ?? null;
    setMood(original);
    setNotes(clean);
    initialize(dailySummaryContentKey(original, clean), !!stored);
  }, [ready, book, date, isFetched, isFetching, isPaused, isError, stored, initialize]);

  return { mood, setMood, notes, setNotes, draft, isPaused, isError, isFetching, refetch };
}
