import { describe, expect, it } from 'vitest';
import { mockTradeStore } from './mockTradeStore';
import { mockJournalStore } from './mockJournalStore';
import type { TradeFormInput } from './tradeForm';

/**
 * 逐筆交易筆記：筆記以 tradeId 為鍵。mockTradeStore 必須鏡射後端：
 * - remove：`journalDeleted` = 「這筆交易刪除前有沒有一篇筆記」，筆記連帶刪除，
 *   同日同商品的其他交易的筆記不受影響。
 * - update：改帳戶／商品／日期後筆記仍掛在同一 tradeId，沒有衝突、沒有搬移。
 *
 * 每個 it 用獨立的 accountId，避免共用模組層級 Map 造成跨測試汙染。
 */

function input(overrides: Partial<TradeFormInput> = {}): TradeFormInput {
  return { sym: 'MNQ', side: 'Long', entry: 21500, exit: 21550, qty: 1, date: '2026-07-20', tags: [], ...overrides };
}

const note = (notes: string) => ({ notes, emotions: [], mistakes: [] });

it('多帳戶合併後依交易日由新到舊，近期交易跨帳戶仍正確', () => {
  const older = mockTradeStore.create('combined-older', input({ date: '2099-08-01' }));
  const newer = mockTradeStore.create('combined-newer', input({ date: '2099-08-02' }));
  const rows = mockTradeStore.getByAccounts([older.accountId, newer.accountId]);
  expect(rows.slice(0, 2).map((trade) => trade.id)).toEqual([newer.id, older.id]);
});

describe('mockTradeStore.remove', () => {
  it('刪除不存在的 id：removed 與 journalDeleted 皆為 false', () => {
    const result = mockTradeStore.remove('does-not-exist');
    expect(result).toEqual({ removed: false, journalDeleted: false });
  });

  it('這筆交易有筆記：journalDeleted 為 true 且筆記被清掉', () => {
    const t1 = mockTradeStore.create('acct-del-with-journal', input());
    mockJournalStore.save(t1.id, note('這筆的筆記'));

    const result = mockTradeStore.remove(t1.id);

    expect(result).toEqual({ removed: true, journalDeleted: true });
    expect(mockJournalStore.get(t1.id)).toBeNull();
  });

  it('這筆交易沒有筆記：journalDeleted 為 false', () => {
    const t1 = mockTradeStore.create('acct-del-no-journal', input());
    expect(mockTradeStore.remove(t1.id)).toEqual({ removed: true, journalDeleted: false });
  });

  it('同日同商品的兄弟交易有筆記、被刪的這筆沒有：journalDeleted 為 false，兄弟的筆記保留', () => {
    const accountId = 'acct-del-sibling';
    const t1 = mockTradeStore.create(accountId, input());
    const t2 = mockTradeStore.create(accountId, input());
    mockJournalStore.save(t2.id, note('兄弟的筆記'));

    const result = mockTradeStore.remove(t1.id);

    expect(result).toEqual({ removed: true, journalDeleted: false });
    expect(mockJournalStore.get(t2.id)).not.toBeNull();
  });

  it('同日同商品的兄弟交易都有筆記：只刪被刪那筆的筆記', () => {
    const accountId = 'acct-del-both';
    const t1 = mockTradeStore.create(accountId, input());
    const t2 = mockTradeStore.create(accountId, input());
    mockJournalStore.save(t1.id, note('A'));
    mockJournalStore.save(t2.id, note('B'));

    const result = mockTradeStore.remove(t1.id);

    expect(result.journalDeleted).toBe(true);
    expect(mockJournalStore.get(t1.id)).toBeNull();
    expect(mockJournalStore.get(t2.id)?.notes).toBe('B');
  });
});

describe('mockTradeStore.update', () => {
  it('改日期／商品後筆記仍掛在同一筆交易，不論同日有沒有其他交易', () => {
    const accountId = 'acct-upd-fields';
    const t1 = mockTradeStore.create(accountId, input());
    mockTradeStore.create(accountId, input({ sym: 'MES', date: '2026-07-22' })); // 目標鍵已有交易也不衝突
    mockJournalStore.save(t1.id, note('跟著走'));

    const result = mockTradeStore.update(t1.id, input({ sym: 'MES', date: '2026-07-22' }));

    expect(result.status).toBe('ok');
    expect(mockJournalStore.get(t1.id)?.notes).toBe('跟著走');
  });

  it('改帳戶：交易搬走、id 不變，筆記仍可由原 id 取得', () => {
    const t1 = mockTradeStore.create('acct-upd-src', input());
    mockJournalStore.save(t1.id, note('跟著搬'));

    const result = mockTradeStore.update(t1.id, input(), 'acct-upd-dst');

    expect(result.status).toBe('ok');
    expect(mockTradeStore.findById(t1.id)?.accountId).toBe('acct-upd-dst');
    expect(mockJournalStore.get(t1.id)?.notes).toBe('跟著搬');
  });

  it('目標日期／商品已有另一筆交易的筆記：不衝突，兩篇各自保留', () => {
    const accountId = 'acct-upd-noconflict';
    const t1 = mockTradeStore.create(accountId, input({ date: '2026-07-20' }));
    const t2 = mockTradeStore.create(accountId, input({ date: '2026-07-22' }));
    mockJournalStore.save(t1.id, note('A'));
    mockJournalStore.save(t2.id, note('B'));

    const result = mockTradeStore.update(t1.id, input({ date: '2026-07-22' }));

    expect(result.status).toBe('ok');
    expect(mockJournalStore.get(t1.id)?.notes).toBe('A');
    expect(mockJournalStore.get(t2.id)?.notes).toBe('B');
  });

  it('找不到交易：not-found', () => {
    expect(mockTradeStore.update('nope', input()).status).toBe('not-found');
  });
});
