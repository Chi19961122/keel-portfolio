/** 與 UserProfileRules 及 users 資料表一致。檢查時只去除名稱與信箱的頭尾空白。 */
export function nameIssue(value: string) {
  const name = value.trim();
  if (!name) return 'register.nameRequired';
  return name.length > 128 ? 'register.nameLong' : null;
}

/** 舊帳戶可用內網網域。公開註冊表單延續完整網域限制。 */
export function emailIssue(value: string, publicRegistration = false) {
  const email = value.trim();
  if (!email) return 'login.emailRequired';
  if (email.length > 256) return 'register.emailLong';
  const pattern = publicRegistration ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/ : /^[^\s@]+@[^\s@]+$/;
  return pattern.test(email) ? null : 'register.emailInvalid';
}

/** 密碼長度以實際送出的內容計算，全空白無效。 */
export function newPasswordIssue(value: string) {
  if (!value.trim()) return 'login.passwordRequired';
  return value.length < 8 ? 'register.minLength' : null;
}
