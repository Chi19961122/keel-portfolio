import { describe, expect, it } from 'vitest';
import { oauthRequestQuery, readOAuthRequest } from './oauthRequest';

describe('readOAuthRequest', () => {
  const search = '?response_type=code&client_id=https%3A%2F%2Fclaude.ai%2Foauth%2Fmeta'
    + '&redirect_uri=https%3A%2F%2Fclaude.ai%2Fapi%2Fmcp%2Fauth_callback&code_challenge=abc'
    + '&code_challenge_method=S256&scope=keel%3Aread+keel%3Awrite&resource=https%3A%2F%2Fx%2Fmcp&state=s1&extra=ignored';

  it('只在授權頁讀出 OAuth 參數，忽略其他參數', () => {
    expect(readOAuthRequest('/oauth/authorize', search)).toEqual({
      response_type: 'code',
      client_id: 'https://claude.ai/oauth/meta',
      redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
      code_challenge: 'abc',
      code_challenge_method: 'S256',
      scope: 'keel:read keel:write',
      resource: 'https://x/mcp',
      state: 's1',
    });
    expect(readOAuthRequest('/oauth/authorize/', search)?.state).toBe('s1');
  });

  it('不是授權頁或沒有 client_id 時回傳 null', () => {
    expect(readOAuthRequest('/', search)).toBeNull();
    expect(readOAuthRequest('/oauth/authorizeX', search)).toBeNull();
    expect(readOAuthRequest('/oauth/authorize', '?state=s1')).toBeNull();
  });

  it('轉回查詢字串時保留空白與特殊字元', () => {
    const request = readOAuthRequest('/oauth/authorize', search)!;
    expect(readOAuthRequest('/oauth/authorize', '?' + oauthRequestQuery(request))).toEqual(request);
  });
});
