import { describe, expect, it, vi } from 'vitest';
import { newWriteId } from './writeId';

describe('newWriteId', () => {
  it('每次開啟的寫入操作獨立，識別碼符合 UUID v4', () => {
    const ids = Array.from({ length: 30 }, () => newWriteId());
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i);
  });

  it('區域網路 HTTP 缺少 randomUUID 時仍可用 getRandomValues', () => {
    const random = vi.fn((bytes: Uint8Array) => bytes.fill(0xff));
    vi.stubGlobal('crypto', { getRandomValues: random });
    try {
      expect(newWriteId()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
      expect(random).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
