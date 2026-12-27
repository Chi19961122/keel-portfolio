import { useRef } from 'react';
import { useIsDemoAccount } from '@/features/auth/useIsDemoAccount';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/Modal/Modal';
import { MobileSheet } from '@/components/MobileSheet/MobileSheet';
import { ActionButton } from '@/components/Icon/ActionButton';
import { useUiStore } from '@/store/uiStore';
import { useDraftSheet } from '@/features/journal/useDraftSave';
import { JournalEditor, type JournalEditorHandle } from './JournalEditor';
import type { Trade } from '@/types/trade';
import styles from './JournalModal.module.css';

interface Props {
  open: boolean;
  onClose: () => void;
  trade: Trade | null;
  startWriting?: boolean;
  markerQuery?: string;
}

/**
 * Journal 彈窗：薄殼，內容由共用的 <see>JournalEditor</see> 提供。
 * - 桌面（>640px）：緊湊 modal 版型，標題列可切換到整頁編輯。
 * - 手機（≤640px）：Modal 為 bottom sheet，內容改用三分頁 sheet 版型（照設計稿 09）。
 */
export function JournalModal({ open, onClose, trade, startWriting, markerQuery }: Props) {
  if (!trade || !open) return null;
  return <JournalDialog key={trade.id} trade={trade} onClose={onClose} startWriting={startWriting} markerQuery={markerQuery} />;
}

function JournalDialog({ trade, onClose, startWriting, markerQuery }: Omit<Props, 'open' | 'trade'> & { trade: Trade }) {
  const { t } = useTranslation();
  const subtitle = useIsDemoAccount() ? t('shell.demoShort') : undefined;
  const openJournalPage = useUiStore((s) => s.openJournalPage);
  const isMobile = useDraftSheet();
  const editorRef = useRef<JournalEditorHandle>(null);
  const closing = useRef(false);

  /**
   * 攔截所有會卸載 JournalEditor 的動作（關閉鈕、Esc、點遮罩、展開整頁）：
   * 先讓 JournalEditor 自己決定「現在關掉安不安全」（見 JournalEditorHandle.requestClose），
   * 只有沒有未寫入的變更或成功儲存才執行 `after`。失敗後另提供確認放棄的動作。
   *
   * 這裡不重造一套判斷——判準（有修改時必須成功儲存）全部留在 JournalEditor 內部，
   * 這一層只負責「先問過再關」，理由同 DailySummaryEditor 的 flushAndClose 模式。
   */
  const attemptClose = (after: () => void) => {
    const handle = editorRef.current;
    if (!handle) {
      after();
      return;
    }
    if (closing.current) return;
    closing.current = true;
    void handle.requestClose().then((ok) => {
      closing.current = false;
      if (ok && editorRef.current === handle) after();
    });
  };

  const handleClose = () => attemptClose(onClose);

  const expand = () => {
    attemptClose(() => {
      onClose();
      openJournalPage(trade);
    });
  };

  // 手機（≤640px）：全螢幕三分頁 sheet（照設計稿 09），左上返回箭頭。
  if (isMobile) {
    return (
      <MobileSheet open onClose={handleClose} title={t('journal.title')} subtitle={subtitle}>
        <JournalEditor ref={editorRef} trade={trade} startWriting={startWriting} markerQuery={markerQuery} onDiscard={onClose} variant="sheet" />
      </MobileSheet>
    );
  }

  // 桌面：共用 Modal（緊湊版），標題列可切換整頁編輯。
  return (
    <Modal
      open
      onClose={handleClose}
      title={
        <span className={styles.titleRow}>
          {t('journal.title')}
          <ActionButton icon="expand" label={t('journal.openFullPage')} onClick={expand} />
        </span>
      }
      subtitle={subtitle}
      width={960}
    >
      <JournalEditor ref={editorRef} trade={trade} startWriting={startWriting} markerQuery={markerQuery} onDiscard={onClose} variant="modal" />
    </Modal>
  );
}
