import { describe, expect, it } from 'vitest';
import {
  MAX_IMAGE_LONG_EDGE,
  MAX_JOURNAL_IMAGES,
  countImagesInHtml,
  scaleDimensions,
} from './imagePaste';

describe('scaleDimensions', () => {
  it('does not upscale images smaller than the max long edge', () => {
    expect(scaleDimensions(800, 600)).toEqual({ width: 800, height: 600 });
    expect(scaleDimensions(1600, 900)).toEqual({ width: 1600, height: 900 });
  });

  it('scales a landscape image so the long edge equals max, keeping ratio', () => {
    const { width, height } = scaleDimensions(3000, 1500);
    expect(width).toBe(MAX_IMAGE_LONG_EDGE);
    expect(height).toBe(800); // 1500 * (1600/3000)
  });

  it('scales a portrait image so the long edge (height) equals max', () => {
    const { width, height } = scaleDimensions(1200, 3600);
    expect(height).toBe(MAX_IMAGE_LONG_EDGE);
    expect(width).toBe(533); // round(1200 * 1600/3600)
  });

  it('handles a square image at exactly the boundary and above', () => {
    expect(scaleDimensions(1600, 1600)).toEqual({ width: 1600, height: 1600 });
    expect(scaleDimensions(3200, 3200)).toEqual({ width: 1600, height: 1600 });
  });

  it('respects a custom max', () => {
    expect(scaleDimensions(2000, 1000, 1000)).toEqual({ width: 1000, height: 500 });
  });

  it('returns dimensions unchanged for zero-size input (no divide-by-zero)', () => {
    expect(scaleDimensions(0, 0)).toEqual({ width: 0, height: 0 });
  });
});

describe('countImagesInHtml', () => {
  it('returns 0 for empty / nullish input', () => {
    expect(countImagesInHtml('')).toBe(0);
    expect(countImagesInHtml(null)).toBe(0);
    expect(countImagesInHtml(undefined)).toBe(0);
    expect(countImagesInHtml('<p>no images here</p>')).toBe(0);
  });

  it('counts img tags regardless of casing and attributes', () => {
    const html =
      '<p>a</p><img src="data:image/jpeg;base64,xxx" style="max-width:100%"><IMG SRC="y"><img\nsrc="z">';
    expect(countImagesInHtml(html)).toBe(3);
  });

  it('does not miscount substrings like "image" in text', () => {
    expect(countImagesInHtml('<p>an image of a cat</p>')).toBe(0);
  });

  it('reaches the journal limit constant with 4 images', () => {
    const html = '<img src="1"><img src="2"><img src="3"><img src="4">';
    expect(countImagesInHtml(html)).toBe(MAX_JOURNAL_IMAGES);
  });
});
