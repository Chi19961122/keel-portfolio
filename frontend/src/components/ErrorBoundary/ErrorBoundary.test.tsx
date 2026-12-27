// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@/i18n'; // fallback 文案走 i18n（en/zh-Hant），需要 i18n 實例先初始化
import { ErrorBoundary } from './ErrorBoundary';

afterEach(() => {
  cleanup();
});

/** 測試用「炸彈」元件：render 時依 props 決定要不要丟例外，模擬「某個元件壞掉」。 */
function Bomb({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('boom：測試用例外，模擬 render 階段的元件錯誤');
  }
  return <div data-testid="bomb-ok">bomb rendered fine</div>;
}

describe('ErrorBoundary', () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // React 攔到子樹錯誤時本身也會打一次 console.error（正常現象）；
    // spy 掉只是不讓測試輸出洗版，下面仍會斷言我們自己的 log 真的有被呼叫到。
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('控制組：什麼都沒壞時正常渲染 children，不會無條件顯示 fallback', () => {
    render(
      <ErrorBoundary>
        <Bomb shouldThrow={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByTestId('bomb-ok')).toBeTruthy();
    expect(screen.queryByText('Something went wrong')).toBeNull();
  });

  it('攔到 render 例外時：壞掉的子樹消失、換成 i18n fallback、錯誤仍進 console（不吞掉）', () => {
    render(
      <ErrorBoundary>
        <Bomb shouldThrow={true} />
      </ErrorBoundary>,
    );

    // 壞掉的內容不在了
    expect(screen.queryByTestId('bomb-ok')).toBeNull();
    // 換成 fallback，文案走 i18n key（非硬寫字串）
    expect(screen.getByText('Something went wrong')).toBeTruthy();
    // fallback 不得洩漏技術錯誤訊息 / stack trace
    expect(screen.queryByText(/boom/)).toBeNull();
    // 錯誤仍要進 console
    expect(consoleErrorSpy).toHaveBeenCalled();
    const loggedByBoundary = consoleErrorSpy.mock.calls.some((call: unknown[]) =>
      call.some((arg) => typeof arg === 'string' && arg.includes('[ErrorBoundary]')),
    );
    expect(loggedByBoundary).toBe(true);
  });

  it('外層（模擬導覽列）在邊界之外，內層壞掉時完全不受影響', () => {
    render(
      <div>
        <nav data-testid="outer-nav">Nav still here</nav>
        <ErrorBoundary>
          <Bomb shouldThrow={true} />
        </ErrorBoundary>
      </div>,
    );

    // 外層 nav 完全沒被拖下水
    expect(screen.getByTestId('outer-nav').textContent).toBe('Nav still here');
    // 內層是 fallback，不是整棵樹消失、也不是白畫面
    expect(screen.getByText('Something went wrong')).toBeTruthy();
  });

  it('「重試」按鈕真的會重新嘗試渲染 children，不是裝飾用的按鈕', () => {
    // 用外部旗標模擬「使用者修好了問題」（例如換帳戶、資料重新抓到）之後 retry 應該成功。
    let shouldThrow = true;
    function Flaky() {
      if (shouldThrow) throw new Error('boom');
      return <div data-testid="bomb-ok">recovered</div>;
    }

    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>,
    );
    expect(screen.getByText('Something went wrong')).toBeTruthy();

    shouldThrow = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(screen.queryByText('Something went wrong')).toBeNull();
    expect(screen.getByTestId('bomb-ok').textContent).toBe('recovered');
  });

  it('resetKeys 改變時自動重置（模擬切換 tab 後離開壞掉的畫面）', () => {
    function Harness({ tab }: { tab: string }) {
      return (
        <ErrorBoundary resetKeys={[tab]}>
          {tab === 'broken' ? <Bomb shouldThrow /> : <div data-testid="bomb-ok">{tab}</div>}
        </ErrorBoundary>
      );
    }

    const { rerender } = render(<Harness tab="broken" />);
    expect(screen.getByText('Something went wrong')).toBeTruthy();

    rerender(<Harness tab="dashboard" />);
    expect(screen.queryByText('Something went wrong')).toBeNull();
    expect(screen.getByTestId('bomb-ok').textContent).toBe('dashboard');
  });

  it('fallback 的「離開」動作會呼叫呼叫端傳入的 onLeave（例如關閉壞掉的 modal）', () => {
    const onLeave = vi.fn();
    render(
      <ErrorBoundary onLeave={onLeave}>
        <Bomb shouldThrow />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('彈窗出錯時焦點留在重試與關閉之間，Escape 只退出當前層', () => {
    const onLeave = vi.fn();
    render(
      <ErrorBoundary variant="overlay" onLeave={onLeave}>
        <Bomb shouldThrow />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alertdialog', { name: 'Something went wrong' })).toBeTruthy();
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(retry.textContent).toBe('');
    expect(document.activeElement).toBe(retry);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('支援自訂 fallback（例如導覽列小工具安靜降級，不顯示任何錯誤 UI）', () => {
    render(
      <ErrorBoundary fallback={null}>
        <Bomb shouldThrow />
      </ErrorBoundary>,
    );
    expect(screen.queryByText('Something went wrong')).toBeNull();
    expect(screen.queryByTestId('bomb-ok')).toBeNull();
  });
});
