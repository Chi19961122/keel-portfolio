import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { useAuthStore } from '@/store/authStore';
import { DailyDrafts, type ActiveEditor, type DraftBook } from './dailyDrafts';

/** 只保留同一次登入尚未存好的每日總結。離開工作區即釋放，不寫進本機儲存。 */
export function DailyDraftProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const demo = useIsDemoAccount();
  const logout = useAuthStore((s) => s.logout);
  const [book] = useState<DraftBook>(() => new Map());
  const [active] = useState(() => new Set<ActiveEditor>());
  const [confirming, setConfirming] = useState(false);

  const session = useMemo(() => ({
    book,
    active,
    requestLogout() {
      if (book.size || [...active].some((editor) => editor.dirty())) setConfirming(true);
      else logout();
    },
  }), [book, active, logout]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (book.size > 0) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      book.clear();
    };
  }, [book]);

  return (
    <DailyDrafts.Provider value={session}>
      {children}
      <ConfirmDialog open={confirming} title={t('journal.logoutTitle')}
        message={t(demo ? 'journal.logoutPractice' : 'journal.logoutWarning')}
        confirmLabel={t('journal.discardLogout')} confirmIcon="signOut"
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          for (const editor of active) editor.discard();
          for (const draft of book.values()) draft.discard();
          book.clear();
          setConfirming(false);
          logout();
        }} />
    </DailyDrafts.Provider>
  );
}
