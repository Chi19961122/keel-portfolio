import { describe, expect, it } from 'vitest';
import {
  ApiStatusError,
  ApiValidationError,
  saveErrorMessage,
  throwIfNotOk,
  writeFailureText,
  type WriteFailureKey,
} from './apiError';

/** 建一個像後端 ValidationProblemDetails 的 400 回應。 */
function problemResponse(errors: Record<string, string[]>, status = 400): Response {
  return new Response(
    JSON.stringify({ type: 'about:blank', title: 'One or more validation errors occurred.', status, errors }),
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  );
}

describe('throwIfNotOk', () => {
  it('2xx 不丟錯', async () => {
    await expect(throwIfNotOk(new Response('', { status: 200 }), 'x')).resolves.toBeUndefined();
  });

  it('把 ValidationProblemDetails 轉成帶欄位訊息的錯誤', async () => {
    const notesMessage = '筆記內容過長（含內嵌圖片上限約 8 MB），請減少圖片數量或縮小圖片。';
    await expect(throwIfNotOk(problemResponse({ Notes: [notesMessage] }), '儲存日記失敗')).rejects.toBeInstanceOf(
      ApiValidationError,
    );
    try {
      await throwIfNotOk(problemResponse({ Notes: [notesMessage] }), '儲存日記失敗');
    } catch (err) {
      expect(saveErrorMessage(err)).toBe(notesMessage);
    }
  });

  it('欄位名不分大小寫（ASP.NET 的 key 大小寫取決於序列化設定）', async () => {
    try {
      await throwIfNotOk(problemResponse({ notes: ['太大了'] }), 'x');
    } catch (err) {
      expect(saveErrorMessage(err)).toBe('太大了');
    }
  });

  it('其他欄位的錯誤不會被誤當成 Notes 的原因', async () => {
    try {
      await throwIfNotOk(problemResponse({ Symbol: ['商品代號不合法'] }), 'x');
    } catch (err) {
      expect(saveErrorMessage(err)).toBeNull();
      expect(err).toBeInstanceOf(ApiValidationError);
    }
  });

  it('body 不是 JSON（502 HTML 錯誤頁）時仍丟錯，不被解析失敗蓋掉', async () => {
    const res = new Response('<html>502 Bad Gateway</html>', { status: 502 });
    await expect(throwIfNotOk(res, '儲存日記失敗')).rejects.toThrow('儲存日記失敗：502');
  });

  it('JSON 但沒有 errors 欄位時丟一般錯誤', async () => {
    const res = new Response(JSON.stringify({ title: 'nope' }), { status: 500 });
    await expect(throwIfNotOk(res, '儲存日記失敗')).rejects.toThrow('儲存日記失敗：500');
  });

  it('非驗證失敗帶著 HTTP 狀態碼（呼叫端要能分辨 403）', async () => {
    const forbidden = new Response(JSON.stringify({ title: '示範帳號為唯讀展示模式', status: 403 }), { status: 403 });
    const err = await throwIfNotOk(forbidden, '新增交易失敗').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiStatusError);
    expect((err as ApiStatusError).status).toBe(403);
  });
});

describe('writeFailureText', () => {
  /** 假翻譯：直接回 key，斷言就能看出選了哪一則文案。 */
  const translate = (key: WriteFailureKey) => key;

  it('403 → 唯讀示範帳號（儲存與刪除都一樣，不是通用失敗文案）', () => {
    const err = new ApiStatusError(403, '新增交易失敗：403');
    expect(writeFailureText(err, 'save', translate)).toBe('common.readOnlyDemo');
    expect(writeFailureText(err, 'delete', translate)).toBe('common.readOnlyDemo');
  });

  it('新增、重試、識別碼衝突分開，HTTP 4xx 不顯示網路中斷提示', async () => {
    expect(writeFailureText(new TypeError('Failed to fetch'), 'create', translate)).toBe('common.saveUnconfirmed');
    expect(writeFailureText(new ApiStatusError(503, 'x'), 'create', translate)).toBe('common.saveUnconfirmed');
    expect(writeFailureText(new ApiStatusError(403, 'x'), 'create', translate)).toBe('common.readOnlyDemo');
    expect(writeFailureText(new ApiStatusError(400, 'x'), 'create', translate)).toBe('common.saveFailed');
    const err = await throwIfNotOk(problemResponse({ RequestId: ['已完成'] }, 409), '寫入').catch((e) => e);
    expect(writeFailureText(err, 'create', translate)).toBe('common.writeConflict');
    expect(writeFailureText(new ApiValidationError(400, { note: ['太長'] }, ''), 'create', translate)).toBe('太長');
  });

  it('後端有欄位驗證訊息 → 原樣顯示第一則', () => {
    const err = new ApiValidationError(400, { Quantity: ['數量必須大於 0'], Symbol: ['商品代號不合法'] }, 'x：400');
    expect(writeFailureText(err, 'save', translate)).toBe('數量必須大於 0');
  });

  it('驗證錯誤但沒有任何可顯示的訊息 → 退回通用文案', () => {
    expect(writeFailureText(new ApiValidationError(400, {}, 'x'), 'save', translate)).toBe('common.saveFailed');
    expect(writeFailureText(new ApiValidationError(400, { Notes: ['  '] }, 'x'), 'save', translate)).toBe(
      'common.saveFailed',
    );
  });

  it('其他失敗（500、斷線、非 Error 的值）→ 依動作選通用文案', () => {
    expect(writeFailureText(new ApiStatusError(500, 'x：500'), 'save', translate)).toBe('common.saveFailed');
    expect(writeFailureText(new TypeError('Failed to fetch'), 'save', translate)).toBe('common.saveFailed');
    expect(writeFailureText(new ApiStatusError(500, 'x：500'), 'delete', translate)).toBe('common.deleteFailed');
    expect(writeFailureText(undefined, 'delete', translate)).toBe('common.deleteFailed');
  });
});

describe('saveErrorMessage', () => {
  it('非驗證錯誤（斷線等）回 null，由呼叫端顯示通用文案', () => {
    expect(saveErrorMessage(new Error('Failed to fetch'))).toBeNull();
    expect(saveErrorMessage(null)).toBeNull();
    expect(saveErrorMessage(undefined)).toBeNull();
  });
});
