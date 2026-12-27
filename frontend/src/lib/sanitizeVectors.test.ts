// @vitest-environment jsdom
//
// fixture 守衛：確認 `docs/sanitizer-vectors.json` 記錄的值仍等於前端模組**現在**的實際輸出。
//
// 為什麼需要這個：那份 fixture 是後端跨邊收斂測試的比對基準。若有人改了白名單、
// 更新了 sanitizeNotes.test.ts 的期望值，卻忘記重新產生 fixture，會發生：
//   前端綠（自己的期望值改過了）
//   後端綠（拿的是過期的 golden）
//   而兩份實作已經分歧
// 也就是一個現存的守衛被靜默掏空——比原本沒有守衛更糟，因為它給了不存在的保證。
//
// 這裡刻意**不重複** sanitizeNotes.test.ts 的向量：那邊是「給人看為什麼」（每條都有
// 中文說明，例如「src 不見＝使用者截圖消失」），這邊是「給機器比對什麼」。
// 兩份重複是刻意的冗餘，不要合併。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanitizeNotes } from './sanitizeNotes';

/** vitest 的 cwd 是 frontend/（設定檔所在處），fixture 在 repo 根的 docs/。 */
const REPO_ROOT = path.resolve(process.cwd(), '..');
const FIXTURE_PATH = path.join(REPO_ROOT, 'docs', 'sanitizer-vectors.json');

/**
 * 失敗訊息。修復路徑必須跟偵測放在一起——否則下一個人看到紅燈卻不知道怎麼修，
 * 最省事的選擇就是把測試註解掉。
 *
 * 短向量可以直接把 vitest 印出的 `Received` 值貼回 fixture 對應欄位；
 * 長向量（十萬字元級 base64）印出來是截斷的，貼不了，只能重新產生。
 * 所以兩條路都給，並指名該改哪一個欄位。
 */
const fixHint = (field: string) =>
  `fixture 的 ${field} 與實作現在的輸出不一致。` +
  '修法二選一：(1) 執行 `npm run vectors:update` 重新產生；' +
  `(2) 把下方 Received 的值貼進 docs/sanitizer-vectors.json 的 ${field}。` +
  '兩者都不要做的話請不要註解掉這條測試——它紅代表後端正在拿過期的 golden 做比對。';

interface Fixture {
  vectors: { id: string; name: string; input: string; expected: string; idempotent: boolean }[];
  parserVectors: { agreed: { id: string; name: string; input: string; expected: string }[] };
  divergent: { cases: { id: string; input: string; frontend: string }[] };
  largeVector: { sourceFile: string; mime: string; inputTemplate: string; expectedTemplate: string };
}

const fixture = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as Fixture;

describe('sanitizer fixture 與實作同步', () => {
  it.each(fixture.vectors.map((v) => [v.id, v.name, v] as const))(
    '主向量 %s（%s）的 expected 仍等於實際輸出',
    (_id, _name, v) => {
      expect(sanitizeNotes(v.input), fixHint(`vectors[id=${v.id}].expected`)).toBe(v.expected);
    },
  );

  it.each(fixture.parserVectors.agreed.map((v) => [v.id, v] as const))(
    'parser 向量 %s 的 expected 仍等於實際輸出',
    (_id, v) => {
      expect(sanitizeNotes(v.input), fixHint(`parserVectors.agreed[id=${v.id}].expected`)).toBe(v.expected);
    },
  );

  it.each(fixture.divergent.cases.map((c) => [c.id, c] as const))(
    'noscript 差異向量 %s 記錄的前端值仍等於實際輸出',
    (_id, c) => {
      // 這幾條前後端刻意不同，但**前端這一半**必須與 fixture 記錄的一致，
      // 否則後端拿來當「已知差異」的基準就是錯的。
      expect(sanitizeNotes(c.input), fixHint(`divergent.cases[id=${c.id}].frontend`)).toBe(c.frontend);
    },
  );

  it('idempotent 旗標誠實（記 true 的就真的冪等）', () => {
    for (const v of fixture.vectors) {
      const once = sanitizeNotes(v.input);
      expect(sanitizeNotes(once) === once, fixHint(`vectors[id=${v.id}].idempotent`)).toBe(v.idempotent);
    }
  });

  it('長向量：真實 PNG 的 base64 逐字元往返不變', () => {
    const { sourceFile, mime, inputTemplate, expectedTemplate } = fixture.largeVector;
    const base64 = readFileSync(path.join(REPO_ROOT, sourceFile)).toString('base64');
    // 短假字串測不出序列化問題，這條刻意用十萬字元級的真實二進位資料。
    expect(base64.length).toBeGreaterThan(10_000);
    const fill = (tpl: string) => tpl.replace('{mime}', mime).replace('{base64}', base64);
    expect(sanitizeNotes(fill(inputTemplate)), fixHint('largeVector.expectedTemplate（值過長無法貼上，只能用 npm run vectors:update）')).toBe(fill(expectedTemplate));
  });

  it('fixture 宣告的產生器路徑仍存在（否則修復路徑就斷了）', () => {
    // 偵測與修復必須是同一條路：測試紅了之後，訊息指向的那支腳本要真的在。
    const generated = (JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as { generatedBy: string }).generatedBy;
    expect(() => readFileSync(path.join(REPO_ROOT, generated))).not.toThrow();
  });
});
