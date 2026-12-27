import { describe, expect, it } from 'vitest';
import { MAX_REFRESH_DELAY_MS, REFRESH_BUFFER_MS, nextRefreshDelayMs, shouldRefreshOnLoad } from './sessionRefresh';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 10, 15, 12, 0, 0);

function makeToken(payload: unknown): string {
  const b64url = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64url({ alg: 'HS256' })}.${b64url(payload)}.sig`;
}

describe('nextRefreshDelayMs', () => {
  it('12 小時的權杖：到期前 5 分鐘換發（與舊行為相同）', () => {
    expect(nextRefreshDelayMs(NOW + 12 * HOUR, NOW)).toBe(12 * HOUR - REFRESH_BUFFER_MS);
  });

  it('30 天的權杖：最多等 12 小時就換發', () => {
    expect(nextRefreshDelayMs(NOW + 30 * DAY, NOW)).toBe(MAX_REFRESH_DELAY_MS);
  });

  // 這條是上限存在的真正理由：超過 2^31−1 的延遲交給 setTimeout 會溢位成立刻觸發，
  // 換發後再排、再立刻觸發，變成不停打後端的迴圈。
  it('任何效期算出來的延遲都低於 setTimeout 的溢位門檻（2^31−1 毫秒）', () => {
    for (const days of [25, 30, 90, 365]) {
      expect(nextRefreshDelayMs(NOW + days * DAY, NOW)).toBeLessThan(2 ** 31 - 1);
    }
  });

  it('已經進入到期前 5 分鐘、或已過期：至少等 1 秒（不排 0 或負數）', () => {
    expect(nextRefreshDelayMs(NOW + 60 * 1000, NOW)).toBe(1000);
    expect(nextRefreshDelayMs(NOW - HOUR, NOW)).toBe(1000);
  });
});

describe('shouldRefreshOnLoad', () => {
  it('「記住我」的權杖（rem 為字串 "true"）→ 載入時換發', () => {
    expect(shouldRefreshOnLoad(makeToken({ sub: '1', rem: 'true' }))).toBe(true);
  });

  it('一般工作階段、舊版沒有 rem claim 的權杖 → 不換發', () => {
    expect(shouldRefreshOnLoad(makeToken({ sub: '1', rem: 'false' }))).toBe(false);
    expect(shouldRefreshOnLoad(makeToken({ sub: '1' }))).toBe(false);
  });

  it('沒有權杖或格式錯誤 → 不換發（不 throw）', () => {
    expect(shouldRefreshOnLoad(null)).toBe(false);
    expect(shouldRefreshOnLoad('garbage')).toBe(false);
  });
});
