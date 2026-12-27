import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { journalKeys } from './queryKeys';

/**
 * 這組測試釘住的性質是：**寫入端只要失效 root，就涵蓋所有日記讀取路徑**。
 *
 * 之所以值得測，是因為這個保證建立在 TanStack Query 的「前綴比對」行為上。
 * 那是文件寫明的行為，但整個修法都靠它成立——把它變成會紅的斷言，
 * 比相信它更可靠（升級 major 版本時這條會先告訴我們）。
 */
describe('journalKeys', () => {
  const allReadKeys = () => [
    journalKeys.entry('42'),
    journalKeys.all(),
    journalKeys.reminder('2026-07-28', ['42']),
    journalKeys.daily('2026-07-28'),
    journalKeys.dailies(),
    journalKeys.tradeText(['42']),
    journalKeys.dailyText(),
  ];

  it('每一條讀取 key 都掛在 root 前綴下', () => {
    for (const key of allReadKeys()) {
      expect(key[0], `${JSON.stringify(key)} 沒有掛在 journal 命名空間下`).toBe(journalKeys.root[0]);
    }
  });

  it('失效 root 會讓所有日記查詢失效（含鈴鐺提醒）', () => {
    const qc = new QueryClient();
    const keys = allReadKeys();
    for (const key of keys) qc.setQueryData(key, { placeholder: true });

    // 全部先是 fresh
    expect(qc.getQueryCache().findAll().every((q) => !q.isStale())).toBe(true);

    void qc.invalidateQueries({ queryKey: journalKeys.root });

    for (const key of keys) {
      const q = qc.getQueryCache().find({ queryKey: key });
      expect(q?.isStale(), `${JSON.stringify(key)} 沒有被 root 失效`).toBe(true);
    }
  });

  it('不會波及非日記的查詢（例如 trades）', () => {
    const qc = new QueryClient();
    qc.setQueryData(['trades', ['acc']], []);
    qc.setQueryData(journalKeys.all(), []);
    void qc.invalidateQueries({ queryKey: journalKeys.root });
    expect(qc.getQueryCache().find({ queryKey: ['trades', ['acc']] })?.isStale()).toBe(false);
  });

  it('features/journal 底下沒有繞過命名空間的裸 query key', () => {
    // 上面幾條證明的是「命名空間本身有效」，證不了「每個 hook 都用了它」——
    // 而後者才是實際的漏洞：新增一個用裸字串當 key 的查詢，root 失效就漏掉它，
    // 而且不會有任何錯誤訊息。這條掃原始碼把那個漏洞也關上。
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const offenders: string[] = [];
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts') || file.startsWith('queryKeys')) continue;
      const src = readFileSync(path.join(dir, file), 'utf8');
      // 只找 queryKey / invalidateQueries / setQueryData 後面直接跟陣列字面值的寫法
      for (const m of src.matchAll(/(queryKey:|invalidateQueries\(\{\s*queryKey:|setQueryData\(\s*)\s*\[/g)) {
        offenders.push(`${file}: ${src.slice(m.index, (m.index ?? 0) + 60).split('\n')[0]}`);
      }
    }
    expect(offenders, '請改用 journalKeys，否則 root 失效涵蓋不到').toEqual([]);
  });

  it('待寫查詢按日期、帳戶範圍分開，交易異動能一次刷新所有提醒', () => {
    const a = journalKeys.reminder('2026-07-28', ['42']);
    const b = journalKeys.reminder('2026-07-28', ['acc|MNQ', 'acc|MES']);
    expect(a).not.toEqual(b);
    expect(a).not.toEqual(journalKeys.reminder('2026-07-29', ['42']));
    const qc = new QueryClient();
    for (const key of [a, b, journalKeys.entry('42')]) qc.setQueryData(key, []);
    void qc.invalidateQueries({ queryKey: journalKeys.reminders });
    expect(qc.getQueryState(a)?.isInvalidated).toBe(true);
    expect(qc.getQueryState(b)?.isInvalidated).toBe(true);
    expect(qc.getQueryState(journalKeys.entry('42'))?.isInvalidated).toBe(false);
  });
});
