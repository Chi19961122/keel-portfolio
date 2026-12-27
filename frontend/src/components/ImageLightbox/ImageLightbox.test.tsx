// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@/i18n';
import { Modal } from '@/components/Modal/Modal';
import { ImageLightbox, isLightboxSrc } from './ImageLightbox';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

// 本專案的 vitest 未開 globals，RTL 不會自動清理；portal 渲染到 body，上一個測試的殘留會讓查詢抓到多個。
afterEach(cleanup);

const img = () => document.body.querySelector('img') as HTMLImageElement;
const transform = () => img().style.transform;
const scaleOf = () => Number(/scale\(([\d.]+)\)/.exec(transform())?.[1]);
const zoomInBtn = () => screen.getByRole('button', { name: /zoom in|放大/i });
const zoomOutBtn = () => screen.getByRole('button', { name: /zoom out|縮小/i });
/** 百分比按鈕（顯示 NN%，點下去回到符合視窗）。 */
const percentBtn = () => screen.getByText(/^\d+%$/);

describe('isLightboxSrc', () => {
  it('只放行內嵌 base64 的 jpeg／png／gif／webp', () => {
    expect(isLightboxSrc(PNG)).toBe(true);
    expect(isLightboxSrc('data:image/jpeg;base64,/9j/4AAQ')).toBe(true);
    expect(isLightboxSrc('data:image/webp;base64,UklGR')).toBe(true);
  });

  it('擋下 svg、遠端網址、javascript、空值', () => {
    expect(isLightboxSrc('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isLightboxSrc('https://example.com/a.png')).toBe(false);
    expect(isLightboxSrc('javascript:alert(1)')).toBe(false);
    expect(isLightboxSrc('')).toBe(false);
    expect(isLightboxSrc(null)).toBe(false);
  });
});

describe('ImageLightbox', () => {
  it('src 合法時顯示放大圖；null 或不合法時不渲染', () => {
    const { rerender } = render(<ImageLightbox src={PNG} onClose={() => {}} />);
    expect(img().getAttribute('src')).toBe(PNG);

    rerender(<ImageLightbox src={null} onClose={() => {}} />);
    expect(document.body.querySelector('img')).toBeNull();

    rerender(<ImageLightbox src="data:image/svg+xml;base64,PHN2Zz4=" onClose={() => {}} />);
    expect(document.body.querySelector('img')).toBeNull();
  });

  it('點遮罩、按關閉鈕、按 Esc 都會關閉', () => {
    const onClose = vi.fn();
    render(<ImageLightbox src={PNG} onClose={onClose} />);

    fireEvent.mouseDown(document.querySelector('[role=dialog]') as Element);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /close image|關閉圖片/i }));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('點圖片本身與工具列不關閉（要留給拖曳、雙擊與縮放）', () => {
    const onClose = vi.fn();
    render(<ImageLightbox src={PNG} onClose={onClose} />);
    fireEvent.mouseDown(img());
    fireEvent.mouseDown(screen.getByRole('toolbar'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('疊在 Modal 之上時，Esc 只關放大視窗、不關下面的 Modal', () => {
    const closeModal = vi.fn();
    const closeLightbox = vi.fn();
    render(
      <>
        <Modal open onClose={closeModal} title="筆記">
          <button type="button">x</button>
        </Modal>
        <ImageLightbox src={PNG} onClose={closeLightbox} />
      </>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(closeLightbox).toHaveBeenCalledTimes(1);
    expect(closeModal).not.toHaveBeenCalled();
  });
});

describe('ImageLightbox 縮放', () => {
  it('預設符合視窗（100%）；＋／－按鈕依倍率縮放；點百分比回到符合視窗', () => {
    render(<ImageLightbox src={PNG} onClose={() => {}} />);
    expect(scaleOf()).toBe(1);
    expect(percentBtn().textContent).toBe('100%');

    fireEvent.click(zoomInBtn());
    expect(scaleOf()).toBe(1.25);
    expect(percentBtn().textContent).toBe('125%');

    fireEvent.click(zoomOutBtn());
    fireEvent.click(zoomOutBtn());
    expect(scaleOf()).toBeCloseTo(0.8, 5);

    fireEvent.click(percentBtn());
    expect(scaleOf()).toBe(1);
  });

  it('鍵盤 + - 0 縮放與重置，且不會關閉視窗', () => {
    const onClose = vi.fn();
    render(<ImageLightbox src={PNG} onClose={onClose} />);
    fireEvent.keyDown(document, { key: '+' });
    expect(scaleOf()).toBe(1.25);
    fireEvent.keyDown(document, { key: '0' });
    expect(scaleOf()).toBe(1);
    fireEvent.keyDown(document, { key: '-' });
    expect(scaleOf()).toBeCloseTo(0.8, 5);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('滾輪向上放大、向下縮小', () => {
    render(<ImageLightbox src={PNG} onClose={() => {}} />);
    const overlay = document.querySelector('[role=dialog]') as Element;
    fireEvent.wheel(overlay, { deltaY: -200 });
    const up = scaleOf();
    expect(up).toBeGreaterThan(1);
    fireEvent.wheel(overlay, { deltaY: 400 });
    expect(scaleOf()).toBeLessThan(up);
  });

  it('換一張圖或重新開啟時回到符合視窗', () => {
    const { rerender } = render(<ImageLightbox src={PNG} onClose={() => {}} />);
    fireEvent.click(zoomInBtn());
    expect(scaleOf()).toBe(1.25);
    rerender(<ImageLightbox src={null} onClose={() => {}} />);
    rerender(<ImageLightbox src={PNG} onClose={() => {}} />);
    expect(scaleOf()).toBe(1);
  });

  it('放大後拖曳可平移；回到符合視窗位移歸零', () => {
    render(<ImageLightbox src={PNG} onClose={() => {}} />);
    fireEvent.click(zoomInBtn());
    fireEvent.click(zoomInBtn());
    fireEvent.mouseDown(img(), { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(window, { clientX: 130, clientY: 90 });
    fireEvent.mouseUp(window);
    expect(transform()).toContain('translate(30px, -10px)');

    fireEvent.click(percentBtn());
    expect(transform()).toContain('translate(0px, 0px)');
  });

  it('符合視窗時拖曳不會移動圖片', () => {
    render(<ImageLightbox src={PNG} onClose={() => {}} />);
    fireEvent.mouseDown(img(), { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(window, { clientX: 150, clientY: 150 });
    fireEvent.mouseUp(window);
    expect(transform()).toContain('translate(0px, 0px)');
  });
});
