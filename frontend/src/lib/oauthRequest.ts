/**
 * MCP OAuth 授權請求（Claude 把瀏覽器帶到 `<app>/oauth/authorize?...`）。
 * 只讀取 OAuth 規格定義的參數，原樣轉交後端檢查；前端不判斷合法性。
 */
export const OAUTH_AUTHORIZE_PATH = '/oauth/authorize';

const FIELDS = [
  'response_type', 'client_id', 'redirect_uri', 'code_challenge',
  'code_challenge_method', 'scope', 'resource', 'state',
] as const;

export type OAuthRequestField = (typeof FIELDS)[number];

/** 授權請求參數；沒帶的欄位不出現。 */
export type OAuthRequest = Partial<Record<OAuthRequestField, string>>;

/** 網址是授權頁時回傳請求參數，否則回傳 null（不是授權頁、或連 client_id 都沒有）。 */
export function readOAuthRequest(pathname: string, search: string): OAuthRequest | null {
  if (pathname.replace(/\/+$/, '') !== OAUTH_AUTHORIZE_PATH) return null;
  const params = new URLSearchParams(search);
  const request: OAuthRequest = {};
  for (const field of FIELDS) {
    const value = params.get(field);
    if (value !== null) request[field] = value;
  }
  return request.client_id ? request : null;
}

/** 轉成查詢字串（預覽 API 用 GET）。 */
export function oauthRequestQuery(request: OAuthRequest): string {
  const params = new URLSearchParams();
  for (const field of FIELDS) {
    const value = request[field];
    if (value !== undefined) params.set(field, value);
  }
  return params.toString();
}
