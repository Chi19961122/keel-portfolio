/** 資金帳本流水類型（五種，與後端 CHECK 約束一致）。 */
export const TRANSACTION_TYPES = ['eval_fee', 'activation_fee', 'reset_fee', 'subscription_fee', 'payout'] as const;
export type TransactionType = typeof TRANSACTION_TYPES[number];

/**
 * 單筆資金帳本流水（買帳號成本／出金）。
 * `amount` 為**已帶符號**的金額（費用為負、payout 為正）——符號由後端／mock 依 `type` 決定，
 * 前端一律直接顯示，不自行判斷正負（見 backend AccountTransactionViewModel）。
 */
export interface AccountTransaction {
  id: string;
  accountId: string;
  type: TransactionType;
  amount: number;
  /** 發生日期（ISO yyyy-MM-dd）。 */
  occurredOn: string;
  /** 備註（純文字；無備註時為 null）。 */
  note?: string | null;
}
