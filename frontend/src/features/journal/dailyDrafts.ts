import { createContext, useContext } from 'react';
import { useAuthStore } from '@/store/authStore';
import type { RetainedSave } from './useDraftSave';

export interface DailyDraft {
  mood: string | null;
  notes: string;
  result: Promise<RetainedSave>;
  discard: () => void;
}
export type DraftBook = Map<string, DailyDraft>;
export interface ActiveEditor {
  dirty: () => boolean;
  discard: () => void;
}

interface DraftSession {
  book: DraftBook;
  active: Set<ActiveEditor>;
  requestLogout: () => void;
}

export const DailyDrafts = createContext<DraftSession | null>(null);

/** 僅攔使用者按下登出。伺服器要求重新登入或跨分頁登出仍立即生效。 */
export function useDraftLogout() {
  const session = useContext(DailyDrafts);
  const logout = useAuthStore((s) => s.logout);
  return session?.requestLogout ?? logout;
}
