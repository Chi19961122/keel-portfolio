// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { readReview, serializeReview, type Review } from './chartReview';
import { readNoteText } from './noteText';
import { sanitizeNotes } from './sanitizeNotes';

it('筆記消毒後保持時間、百分比座標和原始標記文字，文字不會變成 HTML', () => {
  const review: Review = { phase: 'entry', time: '09:42', pins: [
    { x: .3, y: 1, text: '下影線 <img src=x onerror=alert()> & "高" 📈' },
  ] };
  const img = document.createElement('img');
  img.src = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD';
  img.dataset.review = serializeReview(review);
  const box = document.createElement('div');
  box.innerHTML = sanitizeNotes(sanitizeNotes(img.outerHTML));
  expect(box.children).toHaveLength(1);
  expect(readReview(box.querySelector('img')!.dataset.review, 0)).toEqual(review);
});

it('舊圖片保留順序，損壞欄位與越界標記不影響其他圖片', () => {
  expect(readReview(undefined, 1)).toEqual({ phase: 'entry', pins: [] });
  expect(readReview('{', 2)).toEqual({ phase: 'exit', pins: [] });
  expect(readReview(JSON.stringify({ version: 1, phase: 'after', time: '32:00', pins: [
    { x: -1, y: 1, text: '' }, null, { x: 0, y: 0, text: 'ok' },
  ] }), 1)).toEqual({ phase: 'after', pins: [{ x: 0, y: 0, text: 'ok' }] });
});

it('日記摘要、搜尋和複製保留圖上標記文字且不洩漏底圖或屬性', () => {
  const review = serializeReview({ phase: 'entry', pins: [
    { x: 0, y: 1, text: '等回測 &lt; <X> 📈' }, { x: 1.2, y: 0, text: '忽略' }, { x: .5, y: .5, text: '第二根' },
  ] });
  const img = document.createElement('img');
  img.src = 'data:image/png;base64,AAAA';
  img.dataset.review = review;
  const html = sanitizeNotes('前' + img.outerHTML + '後');
  expect(readNoteText(html, 'search')).toBe('前 等回測 &lt; <X> 📈 第二根 後');
  expect(readNoteText(html, 'csv')).toBe('前 [image] 等回測 &lt; <X> 📈 · 第二根 後');
  expect(readNoteText("<img src='data:image/png;base64,AAAA' data-review='{'>", 'search')).toBe('');
  img.removeAttribute('src');
  expect(readNoteText(img.outerHTML, 'search')).toBe('');
  delete img.dataset.review;
  img.src = 'data:image/png;base64,AAAA';
  img.alt = "fake data-review='" + review + "'";
  expect(readNoteText(img.outerHTML, 'search')).toBe('');
});
