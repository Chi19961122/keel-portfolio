/*
 * 防主題閃爍：在 CSS 套用前先讀出已儲存的主題，避免每次進站先閃一下預設色。
 * key 與 uiStore 的 THEME_KEY 同步。
 *
 * 為什麼是獨立檔案而不是 index.html 的 inline script：
 * 後端會送出 `script-src 'self'` 的 CSP，inline script 會被擋掉。改用 hash 的話，
 * hash 得寫在後端程式碼裡、腳本卻在前端，任何一邊改動都會讓另一邊靜默失效，
 * 而失效症狀（主題閃爍）沒人會當成 bug 回報。外部檔案讓兩邊零耦合。
 *
 * 必須維持「head 內的 classic script（無 defer / async / type=module）」——
 * 那是 parser-blocking 的，會在首次繪製前跑完，換成 module 或 defer 就會閃。
 */
try {
  if (localStorage.getItem('chi_theme') === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
} catch {
  /* 無痕模式等情境拿不到 localStorage，維持日輪日景 */
}
