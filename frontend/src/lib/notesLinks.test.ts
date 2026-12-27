// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isOpenableHref, linkHrefFromTarget, linkifyPlainText } from './notesLinks';

describe('isOpenableHref', () => {
  it('只放行 http／https／mailto', () => {
    expect(isOpenableHref('https://example.com/a?b=1')).toBe(true);
    expect(isOpenableHref('http://example.com')).toBe(true);
    expect(isOpenableHref('mailto:a@b.com')).toBe(true);
  });

  it('擋下 javascript／data／file／相對路徑／空值', () => {
    expect(isOpenableHref('javascript:alert(1)')).toBe(false);
    expect(isOpenableHref('JavaScript:alert(1)')).toBe(false);
    expect(isOpenableHref('data:text/html,<script>1</script>')).toBe(false);
    expect(isOpenableHref('file:///etc/passwd')).toBe(false);
    expect(isOpenableHref('/relative')).toBe(false);
    expect(isOpenableHref('#hash')).toBe(false);
    expect(isOpenableHref('')).toBe(false);
    expect(isOpenableHref(null)).toBe(false);
  });
});

describe('linkHrefFromTarget', () => {
  const build = (html: string) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    document.body.appendChild(root);
    return root;
  };

  it('點到 <a>（含其內部元素）回傳 href', () => {
    const root = build('<p>see <a href="https://example.com"><b>link</b></a></p>');
    expect(linkHrefFromTarget(root.querySelector('b'), root)).toBe('https://example.com');
    expect(linkHrefFromTarget(root.querySelector('a'), root)).toBe('https://example.com');
  });

  it('點到一般文字或不可開啟的連結回傳 null', () => {
    const root = build('<p>plain</p><a href="javascript:alert(1)">x</a>');
    expect(linkHrefFromTarget(root.querySelector('p'), root)).toBeNull();
    expect(linkHrefFromTarget(root.querySelector('a'), root)).toBeNull();
  });

  it('root 外面的 <a> 不算', () => {
    const outer = build('<a href="https://example.com"><div id="in"></div></a>');
    const inner = outer.querySelector('#in') as HTMLElement;
    expect(linkHrefFromTarget(inner, inner)).toBeNull();
  });
});

describe('linkifyPlainText', () => {
  it('單一網址變成連結', () => {
    const r = linkifyPlainText('https://example.com/path?q=1');
    expect(r.hasLinks).toBe(true);
    expect(r.html).toBe('<a href="https://example.com/path?q=1" target="_blank">https://example.com/path?q=1</a>');
  });

  it('句中網址：前後文字與換行保留，文字會被跳脫', () => {
    const r = linkifyPlainText('看這個 <b>x</b>\nhttps://example.com 結束');
    expect(r.hasLinks).toBe(true);
    expect(r.html).toBe(
      '看這個 &lt;b&gt;x&lt;/b&gt;<br><a href="https://example.com" target="_blank">https://example.com</a> 結束',
    );
  });

  it('尾端標點與中文標點不算網址的一部分，且仍留在文字裡', () => {
    expect(linkifyPlainText('(https://example.com).').html).toContain('>https://example.com</a>).');
    expect(linkifyPlainText('請看https://example.com，謝謝').html).toBe(
      '請看<a href="https://example.com" target="_blank">https://example.com</a>，謝謝',
    );
  });

  it('網址內的 & 與引號會被跳脫，不能跳出屬性', () => {
    const r = linkifyPlainText('https://example.com/?a=1&b=2');
    expect(r.html).toContain('href="https://example.com/?a=1&amp;b=2"');
  });

  it('沒有網址時 hasLinks 為 false', () => {
    expect(linkifyPlainText('just text').hasLinks).toBe(false);
    expect(linkifyPlainText('javascript:alert(1)').hasLinks).toBe(false);
  });
});
