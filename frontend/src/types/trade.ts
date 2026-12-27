export type TradeSide = 'Long' | 'Short';
export type TradeTimeField = 'entryTime' | 'exitTime';

/** 單筆交易。對應設計原型的資料模型。 */
export interface Trade {
  id: string;
  accountId: string;
  sym: string;
  side: TradeSide;
  /** 作品集為未實現損益（新台幣），成本包含單筆手續費 */
  pnl: number;
  /** 舊交易未記錄來源，不推測費前／費後。 */
  pnlSource?: 'calculated' | 'provided' | 'legacy' | null;
  entry: number;
  /** 作品集沿用 API 欄位名稱，此值為同一 ETF 的固定示意參考價。 */
  exit: number;
  /** 作品集以股為單位。 */
  qty: number;
  /** 交易日期（ISO <c>yyyy-MM-dd</c>） */
  date: string;
  tags: string[];
  /** 持倉分鐘數；缺進／出場時間戳時為 <c>null</c>（不編造假值） */
  holdingMinutes: number | null;
  /**
   * 停損價（選填；歷史欄位，B4 起表單已不再收集）。
   *
   * 2026-07 R 值算法改版：R 不再由停損距離推導，改為 `該筆 pnl ÷ 使用者全部歷史平均虧損`
   * （見 `lib/tradeForm.computeR`、`GET /api/trades/average-loss`）。此欄位保留純粹是
   * 因為既有（貼上匯入／舊表單）資料仍可能帶值，後端 `stop_loss` 欄位保留但停寫；
   * 前端已無任何地方讀取它來計算 R 或任何其他衍生值。
   */
  stopLoss?: number | null;
  /** 手續費（作品集每筆 NT$1） */
  charges?: number | null;
  /** 進場時間（ISO 字串；券商報表匯入才有值） */
  openedAt?: string | null;
  /** 交易備註（純文字，上限 200 字元；未填為 null） */
  notes?: string | null;
  /** 出場時間（ISO 字串；券商報表匯入才有值） */
  closedAt?: string | null;
}

/** 帳戶階段：Evaluation（考核中）／Funded（已出資）。 */
export type AccountStage = 'Evaluation' | 'Funded';

/** 帳戶狀態：Active（存活中）／Passed（通過考核）／Blown（爆倉）／Closed（已關閉）。 */
export type AccountStatus = 'Active' | 'Passed' | 'Blown' | 'Closed';

export interface Account {
  id: string;
  name: string;
  /** prop firm 方案大小（50000／100000／150000…）；未設定時為 null。 */
  planSize?: number | null;
  /** 帳戶階段；未帶時視為 Evaluation。 */
  stage?: AccountStage;
  /** 帳戶狀態；未帶時視為 Active。 */
  status?: AccountStatus;
  /** 開戶日（ISO yyyy-MM-dd）；未設定時為 null。 */
  openedOn?: string | null;
  /** 封存時間（ISO 8601）；null／未帶＝未封存。封存只影響顯示收納，歷史資料與「全部」彙總不變。 */
  archivedAt?: string | null;
}

export interface Platform {
  id: string;
  name: string;
  accounts: Account[];
}

/**
 * 商品規格（全域共用，來自 GET /api/instruments）。
 * pointValue 語意為「單位價格每移動 1.0 的價值」，費前損益 = 價差 × pointValue × 數量。
 */
export interface Instrument {
  symbol: string;
  name: string;
  pointValue: number;
  tickSize: number;
  /** 測試模式的每單位手續費預設值（交易表單可覆寫）。 */
  roundTripFee: number;
}
