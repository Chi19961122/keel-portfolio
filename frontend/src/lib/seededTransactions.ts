import type { AccountTransaction } from '@/types/transaction';

/**
 * mock 模式的資金帳本流水種子資料（無 VITE_API_BASE_URL 時使用）。
 * accountId 對齊 store/uiStore.ts 的 DEFAULT_PLATFORMS（結構與後端 Migration0019 demo 流水一致：
 * 各帳號至少一筆 eval fee，funded／通過考核帳號另有 payout）。
 */
export const SEED_TRANSACTIONS: AccountTransaction[] = [
  { id: 'tx-1', accountId: 'ac-apex-50k', type: 'eval_fee', amount: -179, occurredOn: '2026-02-10', note: null },
  { id: 'tx-2', accountId: 'ac-apex-50k', type: 'activation_fee', amount: -130, occurredOn: '2026-02-24', note: null },
  { id: 'tx-3', accountId: 'ac-apex-50k', type: 'payout', amount: 1500, occurredOn: '2026-04-05', note: 'First payout' },
  { id: 'tx-4', accountId: 'ac-apex-50k', type: 'payout', amount: 900, occurredOn: '2026-05-12', note: null },
  { id: 'tx-5', accountId: 'ac-apex-100k', type: 'eval_fee', amount: -297, occurredOn: '2026-03-05', note: null },
  { id: 'tx-6', accountId: 'ac-apex-100k', type: 'reset_fee', amount: -80, occurredOn: '2026-04-18', note: 'Reset after breach' },
  { id: 'tx-7', accountId: 'ac-topstep-50k', type: 'eval_fee', amount: -165, occurredOn: '2026-03-20', note: null },
  { id: 'tx-8', accountId: 'ac-topstep-150k', type: 'eval_fee', amount: -375, occurredOn: '2026-04-01', note: null },
  { id: 'tx-9', accountId: 'ac-topstep-150k', type: 'activation_fee', amount: -149, occurredOn: '2026-04-10', note: null },
  { id: 'tx-10', accountId: 'ac-topstep-150k', type: 'payout', amount: 2200, occurredOn: '2026-06-02', note: null },
  { id: 'tx-11', accountId: 'ac-mffu-100k', type: 'eval_fee', amount: -85, occurredOn: '2026-05-10', note: null },
  { id: 'tx-12', accountId: 'ac-tradeify-150k', type: 'eval_fee', amount: -230, occurredOn: '2026-05-20', note: null },
  { id: 'tx-13', accountId: 'ac-tradeify-150k', type: 'payout', amount: 900, occurredOn: '2026-06-25', note: null },
  { id: 'tx-14', accountId: 'ac-lucid-50k', type: 'eval_fee', amount: -139, occurredOn: '2026-06-08', note: null },
  { id: 'tx-15', accountId: 'ac-lucid-50k', type: 'subscription_fee', amount: -49, occurredOn: '2026-06-08', note: 'Monthly data fee' },
];
