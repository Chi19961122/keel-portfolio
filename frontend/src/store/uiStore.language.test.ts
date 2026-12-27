// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock('@/lib/apiConfig');
  localStorage.clear();
});

async function load(portfolio: boolean) {
  vi.resetModules();
  vi.doMock('@/lib/apiConfig', () => ({ PORTFOLIO: portfolio }));
  return (await import('./uiStore')).useUiStore;
}

it('中文瀏覽器首次造訪公開版時顯示繁中，切換為英文後重新載入仍保留英文', async () => {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-TW');
  const store = await load(true);
  expect(store.getState().lang).toBe('zh-Hant');
  expect(document.documentElement.lang).toBe('zh-Hant');
  store.getState().toggleLang();
  expect((await load(true)).getState().lang).toBe('en');
  expect(document.documentElement.lang).toBe('en');
});

it('一般版與非中文瀏覽器仍預設英文', async () => {
  const browser = vi.spyOn(navigator, 'language', 'get').mockReturnValue('zh-TW');
  expect((await load(false)).getState().lang).toBe('en');
  browser.mockReturnValue('fr-CA');
  expect((await load(true)).getState().lang).toBe('en');
});
