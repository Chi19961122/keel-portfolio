// iOS Safari 在聚焦字級 <16px 的輸入框時會自動放大頁面（本站輸入框 12.5–13px，
// 每次打字都被縮放，使用者實測回報很干擾）。
// 對策：viewport 加 maximum-scale=1——iOS 10+ 據此停用「聚焦自動縮放」，
// 但**手動雙指縮放仍有效**（Apple 刻意忽略 maximum-scale 於使用者手勢，無障礙不受損）。
// Android 的瀏覽器會真的鎖住手動縮放，所以只在 iOS 裝置掛上。
// 與 theme-init.js 同因（CSP script-src 'self' 擋 inline script）維持外部 classic script。
(function () {
  var isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    // iPadOS 13+ 預設桌面版 UA（回報成 MacIntel），用觸控點數辨識
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIOS) return;
  var meta = document.querySelector('meta[name="viewport"]');
  if (meta) meta.setAttribute('content', meta.getAttribute('content') + ', maximum-scale=1');
})();
