import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { ErrorFallback } from './ErrorFallback';

interface Props {
  children: ReactNode;
  /**
   * 任一值改變時自動清除錯誤、重新嘗試渲染 children（例如切換 tab）。
   * 使用淺比較，不需自己手動重置。
   */
  resetKeys?: unknown[];
  /**
   * fallback 視覺份量：'page' 為整頁級（大留白置中，無背景遮罩）；
   * 'overlay' 為獨立浮層級（modal 專用——自帶遮罩＋置中卡片，因為出錯時該 modal
   * 原本的 Modal 外殼一併被拆掉，fallback 要自己補回「看起來像 modal」的視覺）；
   * 'section' 為頁面內嵌區塊級（緊湊、無遮罩，例如卡片）。預設 'section'。
   */
  variant?: 'page' | 'overlay' | 'section';
  /**
   * fallback 上的「離開」動作。page 級通常傳 `() => window.location.reload()`；
   * overlay/section 級（如 modal）通常傳關閉該浮層的 callback。未提供則 fallback 只顯示「重試」。
   */
  onLeave?: () => void;
  /** 自訂 fallback（例如 nav 上的次要小工具，出錯時想安靜降級成不顯示）；提供時取代預設 ErrorFallback。 */
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
}

/**
 * 例外邊界（Error Boundary）。
 *
 * 為什麼是 class component：React 目前只有 class component 能實作
 * `getDerivedStateFromError` / `componentDidCatch`，沒有對應的 hooks 版本——
 * 這是本專案唯一的 class component 例外，不是舊碼未重構，往後也不應該用 hooks 改寫。
 *
 * 邊界（不要在別處誤以為它攔得到更多）：
 * - 只攔得到子樹 **render / lifecycle** 拋出的例外。
 * - 攔不到事件處理器（onClick 等）、非同步 callback（Promise / setTimeout / fetch）、
 *   也攔不到 SSR 的例外——那些要各自 try/catch 或走 TanStack Query 的 isError。
 * - 開發模式下 React 仍會把錯誤重新拋給瀏覽器（console 顯示紅色 overlay 是正常現象），
 *   不代表這個邊界沒作用；正式建置（production build）不會有 overlay，只會顯示 fallback。
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // 錯誤仍要進 console，不吞掉——開發時要看得到；使用者看到的 fallback 不含這些細節。
    console.error('[ErrorBoundary] caught render error:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: Props) {
    if (!this.state.hasError) return;
    const prevKeys = prevProps.resetKeys ?? [];
    const nextKeys = this.props.resetKeys ?? [];
    const changed =
      prevKeys.length !== nextKeys.length || prevKeys.some((key, i) => key !== nextKeys[i]);
    if (changed) this.reset();
  }

  reset = () => this.setState({ hasError: false });

  render() {
    if (this.state.hasError) {
      if (this.props.fallback !== undefined) return this.props.fallback;
      return (
        <ErrorFallback
          variant={this.props.variant ?? 'section'}
          onRetry={this.reset}
          onLeave={this.props.onLeave}
        />
      );
    }
    return this.props.children;
  }
}
