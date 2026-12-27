import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionButton } from '@/components/Icon/ActionButton';
import { useUiStore } from '@/store/uiStore';
import { JournalEditor, type JournalEditorHandle } from './JournalEditor';
import type { Trade } from '@/types/trade';
import styles from './JournalPage.module.css';

interface Props {
  trade: Trade;
}

/** 整頁 Journal 編輯：較寬的版面與更高的筆記編輯區，返回鈕回到原分頁。 */
export function JournalPage({ trade }: Props) {
  const { t } = useTranslation();
  const closeJournalPage = useUiStore((s) => s.closeJournalPage);
  const setJournalPageGuard = useUiStore((s) => s.setJournalPageGuard);
  const editorRef = useRef<JournalEditorHandle>(null);

  /**
   * 把「離開前先問」的判準登記進全域 store（見 uiStore.journalPageGuard 的說明）：
   * 分頁切換（Topbar 導覽列）與提醒鈴鐺切到另一筆交易，都是跟這裡不同一棵元件樹的
   * 觸發點，攔不到本地的 `attemptClose`——必須靠這個註冊點讓 `setTab` / `openJournalPage`
   * 也能呼叫到同一份 requestClose。掛載時登記、卸載時清掉；閉包內讀 `editorRef.current`
   * 而不是把 ref 內容複製一份，確保永遠問到當下掛載的 JournalEditor 實例。
   */
  useEffect(() => {
    setJournalPageGuard(() => editorRef.current?.requestClose() ?? Promise.resolve(true));
    return () => setJournalPageGuard(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 返回鈕：同 JournalModal 的 attemptClose——先讓 JournalEditor 自己決定現在關掉
   * 安不安全，resolve true 才真的卸載並回到原分頁，不重造判準。
   */
  const attemptClose = () => {
    const handle = editorRef.current;
    if (!handle) {
      closeJournalPage();
      return;
    }
    void handle.requestClose().then((ok) => {
      if (ok) closeJournalPage();
    });
  };

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <ActionButton icon="arrowLeft" tone="soft" label={t('journal.back')} onClick={attemptClose} />
        <h1 className={styles.title}>{t('journal.title')}</h1>
      </div>

      <div className={styles.card}>
        <JournalEditor key={trade.id} ref={editorRef} trade={trade} onDiscard={closeJournalPage} variant="page" />
      </div>
    </div>
  );
}
