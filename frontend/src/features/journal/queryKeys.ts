/**
 * 日記相關的 query key 命名空間。
 *
 * ## 為什麼要有這個檔案
 *
 * 「這筆交易有沒有寫日記」這個判斷散在多條各自獨立的讀取路徑上：單筆日記、
 * 全部日記（行為分析）、今日待寫提醒（鈴鐺）、每日總結。它們不會互相通知，
 * 而寫入端必須**逐一列舉**要失效哪些 key。同一個家族已經出事三次：
 *
 * 1. 空白筆記顯示「已儲存」
 * 2. 刪掉交易後日記變孤兒、UI 到不了
 * 3. 寫完筆記鈴鐺仍顯示 1 —— `useJournalMutation` 只失效了 `['journalAll']`，
 *    漏掉提醒。當時的註解「行為分析聚合依賴全部日記」本身就是證據：
 *    想到了行為分析，沒想到鈴鐺。
 *
 * 逐一列舉的問題不是「這次寫錯了」，是**下一個新增讀取路徑的人必須記得回頭改寫入端**，
 * 而漏掉不會有任何錯誤訊息——只會有一個數字安靜地不更新。
 *
 * ## 做法
 *
 * 全部掛在 `['journal', …]` 前綴下。TanStack Query 的 invalidate 是**前綴比對**，
 * 所以寫入端只要 invalidate `ROOT`，就涵蓋現有與**日後新增**的所有日記讀取路徑。
 * 判準從「有沒有記得列舉」變成「key 有沒有掛在命名空間下」——後者在新增查詢時
 * 就會被這個檔案逼著決定，不會沉默地漏掉。
 *
 * 代價是會多失效一些其實沒變的查詢（例如存交易日記也會讓每日總結重取）。
 * 這個交換是刻意的：多一次重取只是浪費一點頻寬，而少一次失效是**畫面對使用者說謊**，
 * 兩者的代價不對等。
 */
const reminders = ['journal', 'reminder'] as const;

// 只有唯讀摘要在連續切頁時共用。回前景、復線與本地寫入仍重新驗證。
// 編輯器的全文仍每次讀取，不能拿摘要或先前快取解鎖輸入。
export const summaryPolicy = {
  staleTime: 30_000,
  refetchOnWindowFocus: 'always',
  refetchOnReconnect: 'always',
} as const;

export const journalKeys = {
  /** 失效這個前綴即涵蓋以下全部。 */
  root: ['journal'] as const,
  /** 單筆交易的筆記（以 tradeId 為鍵）。 */
  entry: (tradeId: string) => ['journal', 'entry', tradeId] as const,
  /** 全部交易筆記摘要（行為分析／feed 用）。 */
  all: () => ['journal', 'all'] as const,
  /** 交易寫入時只刷新提醒，不打斷編輯中的筆記。 */
  reminders,
  /** 待寫提醒按本地交易日和帳戶範圍分開。 */
  reminder: (iso: string, accountIds: readonly string[]) => [...reminders, iso, accountIds] as const,
  /** 全文只隨帳戶範圍及筆記內容改變，不記錄關鍵字。 */
  tradeText: (accounts: readonly string[]) => ['journal', 'text', 'trades', accounts] as const,
  dailyText: () => ['journal', 'text', 'daily'] as const,
  /** 單日總結。 */
  daily: (date: string | null) => ['journal', 'daily', date] as const,
  /** 每日總結清單。 */
  dailies: () => ['journal', 'dailies'] as const,
};
