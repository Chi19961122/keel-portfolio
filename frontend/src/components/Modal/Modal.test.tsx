// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Modal } from './Modal';
import '@/i18n';

describe('Modal — 疊層', () => {
  afterEach(cleanup);

  it('關閉確認框後還原編輯按鈕，同時離開兩層時則還原頁面的開啟按鈕', () => {
    function Host() {
      const [depth, setDepth] = useState(0);
      return <>
        <button onClick={() => setDepth(1)}>新增</button>
        {depth > 0 && <Modal open title="表單" onClose={() => setDepth(0)}>
          <button onClick={() => setDepth(2)}>離開</button>
          {depth > 1 && <Modal open title="確認" onClose={() => setDepth(1)}>
            <button onClick={() => setDepth(0)}>放棄</button>
          </Modal>}
        </Modal>}
      </>;
    }
    render(<Host />);
    const open = screen.getByText('新增');
    open.focus();
    fireEvent.click(open);
    const leave = screen.getByText('離開');
    leave.focus();
    fireEvent.click(leave);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(leave);
    fireEvent.click(leave);
    fireEvent.click(screen.getByText('放棄'));
    expect(document.activeElement).toBe(open);
  });

  it('兩層 Modal 疊在一起時，Esc 只關最上層', () => {
    const closeBottom = vi.fn();
    const closeTop = vi.fn();
    render(
      <>
        <Modal open onClose={closeBottom} title="下層">
          <button type="button">a</button>
        </Modal>
        <Modal open onClose={closeTop} title="上層">
          <button type="button">b</button>
        </Modal>
      </>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(closeTop).toHaveBeenCalledTimes(1);
    expect(closeBottom).not.toHaveBeenCalled();
  });

  it('上層關閉後，Esc 回到下層', () => {
    const closeBottom = vi.fn();
    const closeTop = vi.fn();
    const { rerender } = render(
      <>
        <Modal open onClose={closeBottom} title="下層">
          <button type="button">a</button>
        </Modal>
        <Modal open onClose={closeTop} title="上層">
          <button type="button">b</button>
        </Modal>
      </>,
    );

    rerender(
      <>
        <Modal open onClose={closeBottom} title="下層">
          <button type="button">a</button>
        </Modal>
        <Modal open={false} onClose={closeTop} title="上層">
          <button type="button">b</button>
        </Modal>
      </>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });

    expect(closeBottom).toHaveBeenCalledTimes(1);
    expect(closeTop).not.toHaveBeenCalled();
  });
});
