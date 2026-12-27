import { PORTFOLIO } from './apiConfig';

/** 錯誤檢討項目。 */
export interface MistakeItem {
  label: string;
  checked: boolean;
}

/** 一筆交易的筆記（逐筆交易筆記：以 tradeId 為鍵，一筆交易至多一篇）。 */
export interface JournalEntry {
  notes: string;
  emotions: string[];
  mistakes: MistakeItem[];
}

/**
 * 日記內容指紋：用來判斷「內容跟已存的比有沒有變」。
 *
 * 存在的理由是一個具體的 bug：編輯器靠一次性旗標擋掉初始化造成的儲存，但當 query 已有快取時，
 * 那個旗標會被「在 state 落地前先跑的那一輪 effect」提前用掉，於是送出一筆使用者從沒動過的儲存，
 * 憑空產生空白日記。改成比對內容之後，判準是**事實**而不是 effect 的執行順序——
 * 順序會隨 React 版本或元件重構改變，內容不會。
 *
 * mistakes 只取 label 與 checked：那是使用者能改的全部，其餘欄位（若日後新增）不該影響「有沒有變」。
 */
export function journalContentKey(
  notes: string,
  emotions: readonly string[],
  mistakes: readonly MistakeItem[],
): string {
  // 前段是完整的 JSON 陣列，後段直接串接 HTML，避免每次按鍵再跳脫整份圖片。
  return JSON.stringify([emotions, mistakes.map((m) => [m.label, m.checked])]) + notes;
}

const MISTAKE_POOL_EN = ['Moved stop loss', 'Oversized position', 'Chased entry', 'No clear plan', 'Ignored trend', 'Revenge trade'];
const MISTAKE_POOL_ZH = ['移動停損', '部位過大', '追高進場', '無明確計畫', '忽略趨勢', '報復性交易'];

/** 標準錯誤檢討清單：六個常見項目、全部未勾選，供使用者自行勾選。 */
export function standardMistakes(lang: 'en' | 'zh'): MistakeItem[] {
  const pool = PORTFOLIO
    ? lang === 'en'
      ? ['Skipped budget check', 'Missed a fee', 'Left cash unallocated', 'Missed a contribution', 'Skipped allocation review', 'Forgot to record a deposit']
      : ['未先核對預算', '漏計手續費', '漏算剩餘預算', '錯過定期投入', '未檢視配置', '漏記投入款項']
    : lang === 'en' ? MISTAKE_POOL_EN : MISTAKE_POOL_ZH;
  return pool.map((label) => ({ label, checked: false }));
}

/**
 * 空白日記（無儲存資料時使用）：不預選情緒、不預勾錯誤。
 * 不變量：新日記不得含任何會被行為分析統計的內容——
 * 情緒 × 績效與錯誤成本報表只能反映使用者的真實輸入。
 */
export function emptyJournalEntry(lang: 'en' | 'zh'): JournalEntry {
  return {
    notes: '',
    emotions: [],
    mistakes: standardMistakes(lang),
  };
}

/** 全資料匯出 `journals[]` 的元素形狀（與後端 `TradeJournalExportViewModel` 一致）。 */
export interface ExportedJournal {
  /** 所屬交易 id，對回 `trades[].id`。 */
  tradeId: string;
  accountId: string;
  symbol: string;
  date: string;
  notes: string;
  emotions: string[];
  mistakes: MistakeItem[];
}

/**
 * mock 模式的全資料匯出：把「以 tradeId 為鍵」的筆記配上所屬交易，組成與 API 模式相同的形狀。
 * 對不到交易的筆記不輸出（與後端 inner join `trades` 的行為一致）。
 */
export function exportJournals(
  trades: readonly { id: string; accountId: string; sym: string; date: string }[],
  entries: readonly { tradeId: string; entry: JournalEntry }[],
): ExportedJournal[] {
  const byId = new Map(trades.map((tr) => [tr.id, tr]));
  return entries.flatMap(({ tradeId, entry }) => {
    const tr = byId.get(tradeId);
    if (!tr) return [];
    return [
      {
        tradeId,
        accountId: tr.accountId,
        symbol: tr.sym,
        date: tr.date,
        notes: entry.notes,
        emotions: entry.emotions,
        mistakes: entry.mistakes,
      },
    ];
  });
}
