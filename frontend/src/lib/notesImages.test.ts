// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { deleteImageKeepCaret, selectImage, selectedImageIn } from './notesImages';

function build(html: string) {
  const root = document.createElement('div');
  root.contentEditable = 'true';
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

describe('selectedImageIn', () => {
  it('Range 剛好包住一張圖片時回傳該圖片', () => {
    const root = build('<p>前<img src="data:image/png;base64,AA">後</p>');
    const img = root.querySelector('img') as HTMLImageElement;
    const range = document.createRange();
    range.selectNode(img);
    expect(selectedImageIn(range, root)).toBe(img);
  });

  it('游標在圖片旁（collapsed）不算', () => {
    const root = build('<p>前<img src="data:image/png;base64,AA">後</p>');
    const range = document.createRange();
    range.setStart(root.querySelector('p') as Node, 1);
    range.collapse(true);
    expect(selectedImageIn(range, root)).toBeNull();
  });

  it('選一段文字、或同時選到文字與圖片，都不算', () => {
    const root = build('<p>前<img src="data:image/png;base64,AA">後</p>');
    const p = root.querySelector('p') as Node;

    const text = document.createRange();
    text.setStart(p.firstChild as Node, 0);
    text.setEnd(p.firstChild as Node, 1);
    expect(selectedImageIn(text, root)).toBeNull();

    const both = document.createRange();
    both.setStart(p, 0);
    both.setEnd(p, 2); // 前 + 圖
    expect(selectedImageIn(both, root)).toBeNull();
  });

  it('編輯區外的圖片不算', () => {
    const root = build('<p>內容</p>');
    const outside = document.createElement('div');
    outside.innerHTML = '<img src="data:image/png;base64,AA">';
    document.body.appendChild(outside);
    const img = outside.querySelector('img') as HTMLImageElement;
    const range = document.createRange();
    range.selectNode(img);
    expect(selectedImageIn(range, root)).toBeNull();
  });
});

describe('deleteImageKeepCaret', () => {
  it('移除圖片、其餘內容不動，selection 變成原位置的游標（不再指著已刪除的圖片）', () => {
    const root = build('<p>前<img src="data:image/png;base64,AA">後</p>');
    const img = root.querySelector('img') as HTMLImageElement;
    selectImage(img);

    deleteImageKeepCaret(img);

    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toBe('前後');
    const sel = document.getSelection() as Selection;
    expect(sel.rangeCount).toBe(1);
    const range = sel.getRangeAt(0);
    expect(range.collapsed).toBe(true);
    expect(range.startContainer).toBe(root.querySelector('p'));
    expect(selectedImageIn(range, root)).toBeNull();
  });

  it('圖片是最後一個子節點時游標落在尾端，不會丟例外', () => {
    const root = build('<p><img src="data:image/png;base64,AA"></p>');
    const img = root.querySelector('img') as HTMLImageElement;
    expect(() => deleteImageKeepCaret(img)).not.toThrow();
    expect(root.querySelector('img')).toBeNull();
  });
});

describe('selectImage', () => {
  it('選取後 selection 剛好是那張圖片', () => {
    const root = build('<p>前<img src="data:image/png;base64,AA">後</p>');
    const img = root.querySelector('img') as HTMLImageElement;
    selectImage(img);
    const sel = document.getSelection();
    expect(sel?.rangeCount).toBe(1);
    expect(selectedImageIn((sel as Selection).getRangeAt(0), root)).toBe(img);
  });
});
