import { describe, expect, it } from 'vitest';
import { emptyJournalEntry, exportJournals, journalContentKey, standardMistakes } from './journal';

describe('journalContentKey', () => {
  const base = emptyJournalEntry('en');

  it('內容相同就指紋相同（重新載入不該被當成使用者編輯）', () => {
    expect(journalContentKey('', base.emotions, base.mistakes)).toBe(
      journalContentKey('', emptyJournalEntry('en').emotions, emptyJournalEntry('en').mistakes),
    );
  });

  it('notes 變了就不同', () => {
    expect(journalContentKey('a', base.emotions, base.mistakes)).not.toBe(
      journalContentKey('b', base.emotions, base.mistakes),
    );
  });

  it('清空既有內容會被視為變更（使用者刻意清空必須寫得回去）', () => {
    // 這正是不能在 API 層用「全空就拒絕」解決的原因。
    expect(journalContentKey('', base.emotions, base.mistakes)).not.toBe(
      journalContentKey('<p>x</p>', base.emotions, base.mistakes),
    );
  });

  it('情緒與錯誤勾選的變更都算變更', () => {
    expect(journalContentKey('', ['FOMO'], base.mistakes)).not.toBe(
      journalContentKey('', [], base.mistakes),
    );
    const checked = base.mistakes.map((m, i) => (i === 0 ? { ...m, checked: true } : m));
    expect(journalContentKey('', base.emotions, checked)).not.toBe(
      journalContentKey('', base.emotions, base.mistakes),
    );
  });

  it('情緒順序不同視為不同（避免把重排誤判成沒變）', () => {
    expect(journalContentKey('', ['A', 'B'], base.mistakes)).not.toBe(
      journalContentKey('', ['B', 'A'], base.mistakes),
    );
  });
});

describe('standardMistakes', () => {
  it('returns 6 standard items, all unchecked, per language', () => {
    const en = standardMistakes('en');
    expect(en).toHaveLength(6);
    for (const m of en) {
      expect(typeof m.label).toBe('string');
      expect(m.checked).toBe(false);
    }
    const zh = standardMistakes('zh');
    expect(zh).toHaveLength(6);
    expect(zh.map((m) => m.label)).toContain('報復性交易');
  });
});

describe('emptyJournalEntry', () => {
  it('starts blank: no notes, no emotions, no checked mistakes', () => {
    const entry = emptyJournalEntry('en');
    expect(entry.notes).toBe('');
    expect(entry.emotions).toEqual([]);
    expect(entry.mistakes).toHaveLength(6);
    expect(entry.mistakes.every((m) => m.checked === false)).toBe(true);
  });

  it('never produces content that behavior analytics would count', () => {
    // 不變量：新日記存檔後，情緒 × 績效與錯誤成本統計都必須為零貢獻。
    for (const lang of ['en', 'zh'] as const) {
      const entry = emptyJournalEntry(lang);
      expect(entry.emotions).toHaveLength(0);
      expect(entry.mistakes.filter((m) => m.checked)).toHaveLength(0);
    }
  });
});

describe('exportJournals（mock 模式全資料匯出）', () => {
  const trades = [
    { id: '1', accountId: 'a1', sym: 'MNQ', date: '2026-07-05' },
    { id: '2', accountId: 'a1', sym: 'MNQ', date: '2026-07-05' },
  ];
  const entry = (notes: string) => ({ notes, emotions: ['Calm'], mistakes: [{ label: 'x', checked: true }] });

  it('輸出與 API 相同的形狀：tradeId 對回 trades[].id，帳戶／商品／日期由交易導出', () => {
    const out = exportJournals(trades, [{ tradeId: '2', entry: entry('<p>b</p>') }]);
    expect(out).toEqual([
      {
        tradeId: '2',
        accountId: 'a1',
        symbol: 'MNQ',
        date: '2026-07-05',
        notes: '<p>b</p>',
        emotions: ['Calm'],
        mistakes: [{ label: 'x', checked: true }],
      },
    ]);
  });

  it('同日同商品兩筆各一篇，不合併', () => {
    const out = exportJournals(trades, [
      { tradeId: '1', entry: entry('A') },
      { tradeId: '2', entry: entry('B') },
    ]);
    expect(out.map((j) => [j.tradeId, j.notes])).toEqual([['1', 'A'], ['2', 'B']]);
  });

  it('對不到交易的筆記不輸出（鏡射後端 inner join trades）', () => {
    expect(exportJournals(trades, [{ tradeId: '999', entry: entry('orphan') }])).toEqual([]);
  });
});
