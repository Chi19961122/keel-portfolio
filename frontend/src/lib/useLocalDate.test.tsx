// @vitest-environment jsdom
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useLocalDate } from './useLocalDate';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('多個畫面共用一個本機午夜計時器，喚醒時重新排程，最後卸載即清除', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59, 700));
  const first = renderHook(useLocalDate);
  const second = renderHook(useLocalDate);
  expect(vi.getTimerCount()).toBe(1);
  expect(first.result.current).toBe('2026-12-31');
  act(() => { vi.advanceTimersByTime(301); });
  expect(first.result.current).toBe('2027-01-01');
  expect(second.result.current).toBe('2027-01-01');
  first.unmount();
  vi.setSystemTime(new Date(2027, 0, 4, 9));
  fireEvent.focus(window);
  expect(second.result.current).toBe('2027-01-04');
  expect(vi.getTimerCount()).toBe(1);
  second.unmount();
  expect(vi.getTimerCount()).toBe(0);
  fireEvent.focus(window);
  expect(vi.getTimerCount()).toBe(0);
});
