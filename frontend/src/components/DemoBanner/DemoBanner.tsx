import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '@/store/uiStore';
import { todayISO } from '@/lib/today';
import { Icon } from '@/components/Icon/Icon';
import { PORTFOLIO } from '@/lib/apiConfig';
import { DemoExample } from './DemoExample';
import { InvestmentExample } from './InvestmentExample';
import styles from './DemoBanner.module.css';

/**
 * 示範帳號的唯讀提示列（置於 Topbar 內，每一頁都看得到）。
 *
 * 為什麼需要：示範帳號的所有寫入都會被後端擋下（403），但畫面上的新增／編輯／刪除按鈕
 * 看起來都能用。沒有這一列的話，第一次試用的人會填完整張表單才被拒絕——
 * 先講清楚「這裡只能看」，比事後才說「存不了」好。
 *
 * 要不要顯示由呼叫端決定（見 features/auth/useIsDemoAccount）；這個元件只負責長相。
 * 用 `role="note"` 而不是 `alert`／`status`：它是常駐的說明，不是剛發生的事件，
 * 不該在每次換頁時被螢幕閱讀器重新播報。
 */
export function DemoBanner() {
  const Example = PORTFOLIO ? InvestmentExample : DemoExample;
  const { t } = useTranslation();
  const [showExample, setShowExample] = useState(false);
  const inJournal = useUiStore((s) => s.journalPageTrade !== null);
  const practice = () => {
    setShowExample(false);
    useUiStore.getState().openDailySummary(todayISO());
  };
  return (
    <div className={styles.banner} role="note">
      <div className={styles.badge}>
        <Icon name="lock" size={14} />
        <span>{t('shell.demoShort')}</span>
        <button type="button" aria-haspopup="dialog" aria-label={t('example.open')} className={styles.open} onClick={() => setShowExample(true)}>
          <Icon name="play" size={15} />
        </button>
      </div>
      {showExample && (
        <Example onClose={() => setShowExample(false)} onPractice={inJournal ? undefined : practice} />
      )}
    </div>
  );
}
