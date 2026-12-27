import { historicalLoss } from '@/lib/outcomes';
import { useQuery } from '@tanstack/react-query';
import { useUiStore } from '@/store/uiStore';
import { mockTradeStore } from '@/lib/mockTradeStore';
import { API_BASE_URL, PORTFOLIO } from '@/lib/apiConfig';
import { apiFetch } from '@/lib/apiClient';

/** `GET /api/trades/average-loss` 的回應（見後端 2026-07 R 值算法改版切片）。 */
export interface AverageLoss {
  /** 使用者全部歷史（全帳戶、全日期）虧損交易的絕對值平均；一筆虧損都沒有時為 `null`。 */
  averageLoss: number | null;
  /** 虧損交易筆數；`averageLoss` 為 `null` 時據此判斷是「無虧損」而非請求失敗。 */
  losingTradeCount: number;
}

async function fetchAverageLossFromApi(): Promise<AverageLoss> {
  const res = await apiFetch('/api/trades/average-loss');
  if (res.ok === false) {
    throw new Error(`取得平均虧損失敗：${res.status}`);
  }
  return (await res.json()) as AverageLoss;
}

function computeAverageLossMock(allTradeAccountIds: string[]): AverageLoss {
  const trades = mockTradeStore.getByAccounts(allTradeAccountIds);
  return historicalLoss(trades);
}

/**
 * 取得「該使用者全部歷史、全部帳戶」的平均虧損金額，供 R 值計算使用
 * （R = 該筆 pnl ÷ averageLoss，2026-07 由停損距離改版，見 `lib/tradeForm.computeR`）。
 *
 * **刻意不接受任何參數、不隨 `activeAccountIds` 或日期範圍變動**——不是文件叮嚀「不要傳」，
 * 是端點根本沒有參數可傳。R 的分母若跟著篩選器變，同一筆交易換個篩選條件就會顯示不同的 R，
 * 數字就失去意義了。
 *
 * mock 模式沒有後端可查，改用 `platforms` 底下**全部**帳戶（不是 `activeAccountIds`）
 * 湊出同樣的「全歷史」語意——這裡也不能只看目前選取的帳戶。
 *
 * `queryKey` 以 `trades` 開頭：新增／編輯／刪除交易後 `useTradeMutations` 既有的
 * `invalidateQueries({ queryKey: ['trades'] })`（前綴比對）就會一併讓這筆快取失效重取，
 * 不需要額外接線——分母（averageLoss）本來就該隨每一筆虧損交易變動。
 */
export function useAverageLoss() {
  // 選 platforms 本身（Zustand 回傳的穩定參照），flatMap 留到 selector 外面算：
  // 若把 `.flatMap()` 放進 selector callback，每次 getSnapshot 都會產生新陣列，
  // 讓 useSyncExternalStore 判定快照變了而觸發重渲染→再次呼叫 selector→又是新陣列，
  // 形成無限迴圈（實測：AddEditTradeModal 掛了 "Maximum update depth exceeded"）。
  // 這裡沿用 Settings.tsx 既有的寫法（選 platforms，flatMap 在 render body 算）。
  const platforms = useUiStore((s) => s.platforms);
  const allAccountIds = platforms.flatMap((p) => p.accounts.map((a) => a.id));
  return useQuery({
    queryKey: ['trades', 'average-loss'],
    enabled: !PORTFOLIO,
    queryFn: () =>
      API_BASE_URL ? fetchAverageLossFromApi() : Promise.resolve(computeAverageLossMock(allAccountIds)),
    staleTime: 60 * 1000,
  });
}
