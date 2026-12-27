/// <reference types="vitest/jsdom" />

// Node 的全域 Web Storage 在部分版本需要檔案參數，會遮住 jsdom 的實作。
// 元件測試固定使用各自 DOM 的儲存區，避免相依於 Node 啟動旗標或本機檔案。
if (typeof jsdom !== 'undefined') {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: jsdom.window[key],
    });
  }
}
