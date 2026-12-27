/**
 * JWT payload 的讀取（純函式）。
 *
 * **不驗簽章**——簽章由後端驗，權限也由後端把關（示範帳號的寫入是後端
 * `DemoAccountWriteFilter` 擋的）。前端讀 claim 用於唯讀提示和避免送出試填內容，
 * 所以被竄改的權杖不會讓任何人多拿到權限。
 */

/** 解出 JWT 的 payload 物件；格式不對（不是三段、不是 base64url、不是 JSON 物件）回 null。 */
export function readJwtPayload(token: string | null): Record<string, unknown> | null {
  if (!token) return null;
  const segment = token.split('.')[1];
  if (!segment) return null;
  try {
    const parsed: unknown = JSON.parse(atob(segment.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * 這張權杖是不是「示範帳號（唯讀展示）」。
 *
 * 後端簽發時把 `users.is_demo` 寫成字串 claim `demo: "true" | "false"`（見 AuthService），
 * 與 `DemoAccountWriteFilter` 判斷的是同一個值、同一種比對（嚴格等於字串 "true"）。
 * 讀不到、格式不對、或是別的值一律當作不是——寧可少顯示一次提示，也不要對一般使用者
 * 誤報「你的帳號是唯讀的」。
 */
export function isDemoToken(token: string | null): boolean {
  return readJwtPayload(token)?.demo === 'true';
}
