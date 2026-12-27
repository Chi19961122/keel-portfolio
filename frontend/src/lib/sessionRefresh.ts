import { readJwtPayload } from './jwtClaims';

/**
 * 權杖自動換發的時間計算（純函式，供 authStore 使用）。
 *
 * 背景：勾選「記住我」的權杖效期是 30 天（後端 `Jwt:RememberExpiryMinutes`），未勾選的是 12 小時。
 * 過去只有「到期前 5 分鐘、而且分頁剛好開著」才會換發，所以每天開一次的人幾乎天天要重新登入。
 */

/** 於權杖到期前這麼久先換發。 */
export const REFRESH_BUFFER_MS = 5 * 60 * 1000;

/**
 * 兩次換發之間最長的等待時間。
 *
 * 必須有上限的理由是 `setTimeout`：延遲超過 2^31−1 毫秒（約 24.8 天）會**溢位成立刻觸發**。
 * 30 天的權杖若直接排「到期前 5 分鐘」，計時器會馬上跑、換發後又排一次、又馬上跑——
 * 變成每秒打一次後端的無窮迴圈。12 小時遠低於溢位門檻，也讓長時間開著的分頁每天至少續期兩次。
 */
export const MAX_REFRESH_DELAY_MS = 12 * 60 * 60 * 1000;

/** 距離下一次換發要等多久（毫秒）：到期前 5 分鐘，但不短於 1 秒、不長於 12 小時。 */
export function nextRefreshDelayMs(expMs: number, nowMs: number): number {
  return Math.min(MAX_REFRESH_DELAY_MS, Math.max(1000, expMs - nowMs - REFRESH_BUFFER_MS));
}

/**
 * App 載入時要不要立刻換發一次。
 *
 * 只有「記住我」的工作階段（權杖帶 `rem: "true"`）才換：這就是「有使用就續期」——
 * 每次打開 App 都把 30 天重新算起，連續 30 天沒開才需要重新登入。
 * 一般工作階段維持原行為（只在到期前換發），不因為打開 App 而延長。
 */
export function shouldRefreshOnLoad(token: string | null): boolean {
  return readJwtPayload(token)?.rem === 'true';
}
