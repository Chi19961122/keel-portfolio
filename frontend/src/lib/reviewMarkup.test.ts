// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { createReviewWriter } from './reviewMarkup';

it('連續改寫特殊字元與多張相同圖片，整篇都等於瀏覽器 HTML', () => {
  const root = document.createElement('div');
  root.innerHTML = '<p>前</p><img src="data:image/png;base64,AAAA"><i>中</i><img src="data:image/png;base64,AAAA">後';
  const [a, b] = root.querySelectorAll('img');
  a.dataset.review = '相同';
  const write = createReviewWriter(root, b);
  let previous = root.innerHTML;
  for (const value of ['相同', '改寫', '"><img onerror=x>', 'a & b', '中文📷', '&lt;']) {
    previous = write(value, previous);
    expect(previous).toBe(root.innerHTML);
    expect(a.dataset.review).toBe('相同');
    expect(b.dataset.review).toBe(value);
  }
  root.append('增加的內容');
  expect(write('重新整理', root.innerHTML)).toBe(root.innerHTML);
  expect(root.querySelectorAll('img')).toHaveLength(2);
});
