import { describe, expect, it } from 'vitest';
import { isDemoToken, readJwtPayload } from './jwtClaims';

/** 組一張未簽章的假 JWT（base64url payload）；本模組不驗簽章，簽章段放什麼都可以。 */
function makeToken(payload: unknown): string {
  const b64url = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.signature`;
}

describe('readJwtPayload', () => {
  it('解出 payload 物件', () => {
    expect(readJwtPayload(makeToken({ sub: '1', demo: 'true' }))).toEqual({ sub: '1', demo: 'true' });
  });

  it('null／空字串／不是三段的字串 → null', () => {
    expect(readJwtPayload(null)).toBeNull();
    expect(readJwtPayload('')).toBeNull();
    expect(readJwtPayload('not-a-jwt')).toBeNull();
  });

  it('payload 不是合法 base64／JSON → null（不 throw）', () => {
    expect(readJwtPayload('a.%%%.c')).toBeNull();
    expect(readJwtPayload(`a.${btoa('not json')}.c`)).toBeNull();
  });

  it('payload 是 JSON 但不是物件（陣列、字串）→ null', () => {
    expect(readJwtPayload(makeToken(['demo']))).toBeNull();
    expect(readJwtPayload(makeToken('true'))).toBeNull();
  });
});

describe('isDemoToken', () => {
  it('demo claim 為字串 "true" → 是示範帳號', () => {
    expect(isDemoToken(makeToken({ sub: '1', demo: 'true' }))).toBe(true);
  });

  it('demo claim 為 "false" 或缺少 → 不是', () => {
    expect(isDemoToken(makeToken({ sub: '2', demo: 'false' }))).toBe(false);
    expect(isDemoToken(makeToken({ sub: '2' }))).toBe(false);
  });

  // 後端 DemoAccountWriteFilter 比對的是字串 "true"；布林 true 或 "True" 都不是後端會簽發的值，
  // 這裡跟著嚴格比對，避免前端說「唯讀」而後端其實放行（或反過來）。
  it('不是字串 "true" 的近似值（布林 true、"True"、1）→ 不是', () => {
    expect(isDemoToken(makeToken({ demo: true }))).toBe(false);
    expect(isDemoToken(makeToken({ demo: 'True' }))).toBe(false);
    expect(isDemoToken(makeToken({ demo: 1 }))).toBe(false);
  });

  it('沒有權杖或格式錯誤 → 不是（不 throw）', () => {
    expect(isDemoToken(null)).toBe(false);
    expect(isDemoToken('garbage')).toBe(false);
  });
});
