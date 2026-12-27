// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@/i18n'; // 關閉鈕的 aria-label 走 i18n（common.close）
import { ToastViewport } from './Toast';
import { useToastStore } from '@/store/toastStore';

/**
 * ToastViewport 是使用者得知「刪除交易連帶刪掉日記」的唯一管道，因此本測試
 * 直接斷言 a11y 屬性（role="alert"，隱含 aria-live="assertive"——見 Toast.tsx
 * 註解說明為何不是較常見的 role="status"）與可手動關閉／自動消失行為，
 * 而不是只斷言文字出現在畫面上——那樣測不出 a11y 屬性被拿掉。
 */
afterEach(() => {
  cleanup();
  useToastStore.setState({ messages: [] });
  vi.useRealTimers();
});

beforeEach(() => {
  useToastStore.setState({ messages: [] });
});

describe('ToastViewport', () => {
  it('沒有任何 toast 時不渲染任何東西', () => {
    const { container } = render(<ToastViewport />);
    expect(container.firstChild).toBeNull();
  });

  it('show() 之後：以 role="alert"（隱含 aria-live="assertive"）顯示訊息文字', () => {
    render(<ToastViewport />);
    act(() => {
      useToastStore.getState().show('這筆交易的筆記已一併刪除。');
    });

    const alertEl = screen.getByRole('alert');
    expect(screen.getByText('這筆交易的筆記已一併刪除。')).toBeTruthy();
    // role="alert" 隱含 aria-live="assertive"；明寫的 aria-live 若打架（例如殘留 "polite"）
    // 會蓋掉隱含值，故額外斷言沒有被覆寫成 polite。
    expect(alertEl.getAttribute('aria-live')).not.toBe('polite');
  });

  it('點關閉鈕：該則訊息從畫面消失', () => {
    render(<ToastViewport />);
    act(() => {
      useToastStore.getState().show('可手動關閉的訊息');
    });
    expect(screen.getByText('可手動關閉的訊息')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.queryByText('可手動關閉的訊息')).toBeNull();
  });

  it('超過自動消失時間後：訊息自行消失，不需使用者手動關閉', () => {
    vi.useFakeTimers();
    render(<ToastViewport />);
    act(() => {
      useToastStore.getState().show('會自動消失的訊息');
    });
    expect(screen.getByText('會自動消失的訊息')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(10000);
    });

    expect(screen.queryByText('會自動消失的訊息')).toBeNull();
  });
});
