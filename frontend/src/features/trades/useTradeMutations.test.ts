import { describe, expect, it } from 'vitest';
import { parseDeleteResult } from './useTradeMutations';

/**
 * parseDeleteResult 讓「刪除交易連帶刪掉日記」這個訊號能活著抵達前端
 * （後端 DELETE /api/trades/{id} 從 204 改為 200，body 帶 journalDeleted）。
 *
 * 向下相容是硬性規則：body 解析失敗或缺欄位一律視為 false，不 throw——
 * 舊版後端可能還在回 204，前端不該因此炸掉「刪除已經成功」這件事。
 */

function fakeResponse(json: unknown): Response {
  return { json: async () => json } as Response;
}

describe('parseDeleteResult', () => {
  it('body 帶 journalDeleted: true 時回傳 true', async () => {
    const result = await parseDeleteResult(fakeResponse({ journalDeleted: true }));
    expect(result).toEqual({ journalDeleted: true });
  });

  it('body 帶 journalDeleted: false 時回傳 false', async () => {
    const result = await parseDeleteResult(fakeResponse({ journalDeleted: false }));
    expect(result).toEqual({ journalDeleted: false });
  });

  it('body 缺 journalDeleted 欄位時視為 false（不 throw）', async () => {
    const result = await parseDeleteResult(fakeResponse({}));
    expect(result).toEqual({ journalDeleted: false });
  });

  it('body 解析失敗（例如舊版後端仍回 204 無內容）時視為 false（不 throw）', async () => {
    const res = { json: async () => { throw new Error('Unexpected end of JSON input'); } } as unknown as Response;
    const result = await parseDeleteResult(res);
    expect(result).toEqual({ journalDeleted: false });
  });

  it('journalDeleted 為非 boolean 真值（例如字串 "true"）時不誤判為 true', async () => {
    const result = await parseDeleteResult(fakeResponse({ journalDeleted: 'true' }));
    expect(result).toEqual({ journalDeleted: false });
  });
});
