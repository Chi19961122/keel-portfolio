/**
 * 浮層堆疊（最後一個＝最上層）。
 * 浮層可以疊在浮層上（例如每日總結編輯器的「當日檢討」列開啟該筆交易筆記，筆記裡再點圖片放大）；
 * 每個浮層都在 document 上聽 Esc／Tab，若不分層，按一次 Esc 會把上下兩層一起關掉、
 * Tab 焦點鎖也會互搶。只有最上層回應鍵盤事件。Modal 與 ImageLightbox 共用同一個堆疊。
 */
const stack: symbol[] = [];

export interface LayerHandle {
  /** 這一層目前是不是最上層。 */
  isTop: () => boolean;
  /** 離開堆疊（浮層關閉或卸載時呼叫）。 */
  release: (restoreFocus?: () => void) => void;
}

/** 浮層開啟時呼叫，加入堆疊最上層。 */
export function pushLayer(): LayerHandle {
  const previous = stack.at(-1);
  const token = Symbol('layer');
  stack.push(token);
  return {
    isTop: () => stack[stack.length - 1] === token,
    release: (restoreFocus) => {
      const at = stack.indexOf(token);
      if (at === -1) return;
      stack.splice(at, 1);
      // 兩層同時關閉時，外層可能已將焦點還給頁面。避免內層再聚焦正要卸載的表單。
      if (!previous || stack.includes(previous)) restoreFocus?.();
    },
  };
}
