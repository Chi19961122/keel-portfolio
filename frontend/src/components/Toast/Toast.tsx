import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/Icon/Icon';
import { useToastStore } from '@/store/toastStore';
import styles from './Toast.module.css';

/** 單則 toast 自動消失前顯示的時間（毫秒）——留夠時間讀完一句中文/英文短句。 */
const AUTO_DISMISS_MS = 10000;

/**
 * 全域 toast 顯示區。掛在 App 殼層根層級一次即可，訂閱 `useToastStore` 的訊息佇列。
 *
 * 目前唯一使用場景：刪除交易連帶刪掉日記時的事後告知（見 useTradeMutations）。
 *
 * **刻意用 `role="alert"`（隱含 `aria-live="assertive"`），不是比較常見的
 * `role="status"` + `aria-live="polite"`——不要「順手改回比較有禮貌的 status」。**
 * 理由：`polite` 只在螢幕閱讀器閒下來時才播報，可能被延後甚至整個略過；而這則
 * toast 同時具備三個條件：(1) 報的是不可逆的資料遺失（日記被永久刪掉）、
 * (2) 只在壞事發生時才出現——「沒有 toast」＝「沒事」，(3) 會在數秒後自動從
 * DOM 移除。三者疊加時，被延後的 polite 播報若拖到元素已經被移除，就什麼都
 * 不會播——而「沒播出來」在這個設計下與「你的日記還在」無法區分，正好是這個
 * 功能存在理由的反面。`alert` 常被詬病濫用，但「罕見、後果不可逆、會自動消失」
 * 正是它該用的場合。
 *
 * 訊息顯示在畫面頂端，固定在可捲動內容與彈窗上方。
 */
export function ToastViewport() {
  const messages = useToastStore((s) => s.messages);
  const dismiss = useToastStore((s) => s.dismiss);

  if (messages.length === 0) return null;

  return (
    <div className={styles.viewport} role="alert">
      {messages.map((m) => (
        <ToastItem key={m.id} id={m.id} text={m.text} onDismiss={dismiss} />
      ))}
    </div>
  );
}

interface ToastItemProps {
  id: number;
  text: string;
  onDismiss: (id: number) => void;
}

function ToastItem({ id, text, onDismiss }: ToastItemProps) {
  const { t } = useTranslation();
  // ref 存最新的 onDismiss/id，讓自動消失計時器不必在每次 render 重建。
  // 在 effect 裡更新而不是 render 期間直接寫（React 規則：render 不得改 ref）；
  // 計時器最快也要 AUTO_DISMISS_MS 後才讀它，屆時早已更新完成。
  const dismissRef = useRef(() => onDismiss(id));
  useEffect(() => {
    dismissRef.current = () => onDismiss(id);
  });

  useEffect(() => {
    const timer = setTimeout(() => dismissRef.current(), AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className={styles.toast}>
      <span className={styles.text}>{text}</span>
      <button
        type="button"
        className={styles.close}
        onClick={() => onDismiss(id)}
        aria-label={t('common.close')}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}
