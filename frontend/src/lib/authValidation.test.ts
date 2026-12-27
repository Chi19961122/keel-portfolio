import { describe, expect, it } from 'vitest';
import { emailIssue, nameIssue, newPasswordIssue } from './authValidation';

describe('帳戶欄位限制', () => {
  it('顯示名稱和信箱去頭尾空白後檢查資料庫邊界', () => {
    expect(nameIssue('  ' + '名'.repeat(128))).toBeNull();
    expect(nameIssue('名'.repeat(129))).toBe('register.nameLong');
    expect(nameIssue('   ')).toBe('register.nameRequired');
    expect(emailIssue(' a@' + 'b'.repeat(254))).toBeNull();
    expect(emailIssue('a@' + 'b'.repeat(255))).toBe('register.emailLong');
  });

  it('既有內網信箱可登入，公開註冊仍要有完整網域', () => {
    expect(emailIssue(' desk+1@local ')).toBeNull();
    expect(emailIssue('desk@local', true)).toBe('register.emailInvalid');
    expect(emailIssue('desk+1@local.test', true)).toBeNull();
    expect(emailIssue('a b@host')).toBe('register.emailInvalid');
    expect(emailIssue('@host')).toBe('register.emailInvalid');
    expect(emailIssue('a@@host')).toBe('register.emailInvalid');
    expect(emailIssue('   ')).toBe('login.emailRequired');
  });

  it('新密碼不得全空白，字數含原本輸入的頭尾空白', () => {
    expect(newPasswordIssue('        ')).toBe('login.passwordRequired');
    expect(newPasswordIssue('1234567')).toBe('register.minLength');
    expect(newPasswordIssue(' 123456 ')).toBeNull();
  });
});
