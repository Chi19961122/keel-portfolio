import { describe, expect, it } from 'vitest';
import { buildAccountOptions, buildAccountNames, findAccountLabel } from './accountLabel';
import type { Platform } from '@/types/trade';

const platforms: Platform[] = [
  {
    id: 'pf-a',
    name: 'Apex Trader Funding',
    accounts: [
      { id: 'ac-1', name: 'Apex 50K #1' },
      { id: 'ac-2', name: 'Apex 100K #2' },
    ],
  },
  {
    id: 'pf-b',
    name: 'Topstep',
    accounts: [{ id: 'ac-3', name: 'Topstep 50K Combine' }],
  },
];

const identity = (name: string) => name;

describe('buildAccountOptions', () => {
  it('攤平所有平台的帳戶,標籤格式為「平台 · 帳戶」', () => {
    const options = buildAccountOptions(platforms, identity);
    expect(options).toEqual([
      { id: 'ac-1', label: 'Apex Trader Funding · Apex 50K #1' },
      { id: 'ac-2', label: 'Apex Trader Funding · Apex 100K #2' },
      { id: 'ac-3', label: 'Topstep · Topstep 50K Combine' },
    ]);
  });

  it('套用呼叫端注入的 displayName（例如語言翻譯）', () => {
    const translate = (name: string) => (name === 'Topstep' ? 'Topstep 中文' : name);
    const options = buildAccountOptions(platforms, translate);
    expect(options[2].label).toBe('Topstep 中文 · Topstep 50K Combine');
  });

  it('沒有任何平台時回傳空陣列', () => {
    expect(buildAccountOptions([], identity)).toEqual([]);
  });
});

describe('findAccountLabel', () => {
  it('找得到時回傳組好的標籤', () => {
    expect(findAccountLabel('ac-3', platforms, identity)).toBe('Topstep · Topstep 50K Combine');
  });

  it('找不到時回傳 null（帳戶可能已被刪除，呼叫端顯示「—」，不編造）', () => {
    expect(findAccountLabel('ac-does-not-exist', platforms, identity)).toBeNull();
  });
});

describe('buildAccountOptions / findAccountLabel — 撞名消歧（#22 verify-account 驗收 REFUTED 反例）', () => {
  it('同一平台底下兩個同名帳戶：各自加上 (序號) 尾碼，label 唯一', () => {
    const dup: Platform[] = [
      {
        id: 'pf-a',
        name: 'Apex Trader Funding',
        accounts: [
          { id: 'ac-dup-1', name: '50K' },
          { id: 'ac-dup-2', name: '50K' },
        ],
      },
    ];
    const options = buildAccountOptions(dup, identity);
    expect(options).toEqual([
      { id: 'ac-dup-1', label: 'Apex Trader Funding · 50K (1)' },
      { id: 'ac-dup-2', label: 'Apex Trader Funding · 50K (2)' },
    ]);
    // 唯一性：反查（label→id，交易表單 Dropdown 的做法）不會再取到錯的那個。
    expect(options.find((o) => o.label === 'Apex Trader Funding · 50K (2)')?.id).toBe('ac-dup-2');
  });

  it('兩個同名平台，各自底下同名帳戶：組出來的字串一樣會撞，一樣要消歧', () => {
    const dup: Platform[] = [
      { id: 'pf-a1', name: 'Apex', accounts: [{ id: 'ac-a1', name: '50K' }] },
      { id: 'pf-a2', name: 'Apex', accounts: [{ id: 'ac-a2', name: '50K' }] },
    ];
    const options = buildAccountOptions(dup, identity);
    expect(options).toEqual([
      { id: 'ac-a1', label: 'Apex · 50K (1)' },
      { id: 'ac-a2', label: 'Apex · 50K (2)' },
    ]);
  });

  it('三個以上同名帳戶：序號依序遞增，全部唯一', () => {
    const dup: Platform[] = [
      {
        id: 'pf-a',
        name: 'Apex',
        accounts: [
          { id: 'ac-1', name: '50K' },
          { id: 'ac-2', name: '50K' },
          { id: 'ac-3', name: '50K' },
        ],
      },
    ];
    const labels = buildAccountOptions(dup, identity).map((o) => o.label);
    expect(labels).toEqual(['Apex · 50K (1)', 'Apex · 50K (2)', 'Apex · 50K (3)']);
    expect(new Set(labels).size).toBe(3);
  });

  it('沒有撞名時不加尾碼（不影響既有無碰撞情境的顯示格式）', () => {
    const options = buildAccountOptions(platforms, identity);
    expect(options.every((o) => /\(\d+\)$/.test(o.label) === false)).toBe(true);
  });

  it('findAccountLabel 對撞名帳戶回傳各自唯一、可分辨的標籤（稽核欄不再照不出錯記）', () => {
    const dup: Platform[] = [
      {
        id: 'pf-a',
        name: 'Apex Trader Funding',
        accounts: [
          { id: 'ac-dup-1', name: '50K' },
          { id: 'ac-dup-2', name: '50K' },
        ],
      },
    ];
    const label1 = findAccountLabel('ac-dup-1', dup, identity);
    const label2 = findAccountLabel('ac-dup-2', dup, identity);
    expect(label1).not.toBeNull();
    expect(label2).not.toBeNull();
    expect(label1).not.toBe(label2);
  });
});

describe('disambiguateLabels — 固定點收斂（#22 verify-account 驗收 REFUTED 第三輪反例：尾碼撞上手動命名）', () => {
  it('兩個自動撞名帳戶 + 一個手動命名剛好等於消歧後字串的帳戶：單輪加尾碼會被打穿，固定點迭代要收斂成三個都唯一', () => {
    // 帳戶名是自由文字（EditableName.commit 只 trim），使用者可以手動把第三個帳戶取名成
    // 剛好等於「前兩個撞名帳戶消歧後會產生的字串」——驗收者的原始反例，選第三列送出 ac-A。
    const killer: Platform[] = [
      {
        id: 'pf-a',
        name: 'Apex Trader Funding',
        accounts: [
          { id: 'ac-A', name: '50K' },
          { id: 'ac-B', name: '50K' },
          { id: 'ac-C', name: '50K (1)' }, // 手動命名，剛好撞上單輪消歧會吐出的「50K (1)」
        ],
      },
    ];
    const options = buildAccountOptions(killer, identity);
    const labels = options.map((o) => o.label);
    // 全部唯一：不能有任何兩個帳戶算出同一個字串。
    expect(new Set(labels).size).toBe(3);
    // 反查也對得上（顯示端的正確性，選帳戶的正確性另由 Dropdown 的值型 API 保證，不靠這裡）。
    expect(options.find((o) => o.id === 'ac-A')?.label).toBe(labels[0]);
    expect(options.find((o) => o.id === 'ac-C')?.label).toBe(labels[2]);
  });

  it('五層連鎖撞名（每一輪消歧的結果又撞上下一個手動命名的帳戶）：多輪迭代後仍全部唯一', () => {
    // 建構一條刻意的撞名鏈：C0 出現兩次，C1..C4 分別是「消歧過程中可能產生」的字串，
    // 逼演算法跑超過一輪才收斂，驗證迴圈真的會反覆重新統計，不是只跑一次。
    const chain: Platform[] = [
      {
        id: 'pf-x',
        name: 'X',
        accounts: [
          { id: 'ac-0a', name: 'N' },
          { id: 'ac-0b', name: 'N' },
          { id: 'ac-1', name: 'N (1)' },
          { id: 'ac-2', name: 'N (1) (1)' },
          { id: 'ac-3', name: 'N (1) (1) (1)' },
        ],
      },
    ];
    const options = buildAccountOptions(chain, identity);
    const labels = options.map((o) => o.label);
    expect(new Set(labels).size).toBe(5);
  });

  it('property：任意撞名組合下，buildAccountOptions 回傳的 label 一律唯一', () => {
    const cases: Platform[][] = [
      // 無撞名。
      platforms,
      // 單一撞名組。
      [{ id: 'p1', name: 'Firm', accounts: [{ id: 'a1', name: 'Acc' }, { id: 'a2', name: 'Acc' }] }],
      // 多組各自撞名（同一平台內兩組）。
      [
        {
          id: 'p1',
          name: 'Firm',
          accounts: [
            { id: 'a1', name: 'Acc' },
            { id: 'a2', name: 'Acc' },
            { id: 'a3', name: 'Other' },
            { id: 'a4', name: 'Other' },
          ],
        },
      ],
      // 跨平台撞名。
      [
        { id: 'p1', name: 'Firm', accounts: [{ id: 'a1', name: 'Acc' }] },
        { id: 'p2', name: 'Firm', accounts: [{ id: 'a2', name: 'Acc' }] },
      ],
      // 手動命名打穿單輪消歧。
      [
        {
          id: 'p1',
          name: 'Firm',
          accounts: [
            { id: 'a1', name: 'Acc' },
            { id: 'a2', name: 'Acc' },
            { id: 'a3', name: 'Acc (1)' },
            { id: 'a4', name: 'Acc (2)' },
          ],
        },
      ],
    ];

    for (const testPlatforms of cases) {
      const labels = buildAccountOptions(testPlatforms, identity).map((o) => o.label);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });
});

describe('buildAccountOptions — 封存帳戶過濾', () => {
  const withArchived: Platform[] = [
    {
      id: 'pf-a',
      name: 'Apex',
      accounts: [
        { id: 'ac-1', name: '50K #1' },
        { id: 'ac-2', name: '50K #2', archivedAt: '2026-09-01T00:00:00Z' },
      ],
    },
  ];

  it('預設不過濾：封存帳戶仍解得到（交易列表帳戶欄、findAccountLabel 都依賴這點）', () => {
    expect(buildAccountOptions(withArchived, identity).map((o) => o.id)).toEqual(['ac-1', 'ac-2']);
    expect(findAccountLabel('ac-2', withArchived, identity)).toBe('Apex · 50K #2');
  });

  it('excludeArchived：封存帳戶不出現在新增記錄的選項', () => {
    const ids = buildAccountOptions(withArchived, identity, { excludeArchived: true }).map((o) => o.id);
    expect(ids).toEqual(['ac-1']);
  });

  it('keepIds：編輯舊記錄時，其原本所屬的封存帳戶保留，不會被誤判成已刪除', () => {
    const ids = buildAccountOptions(withArchived, identity, { excludeArchived: true, keepIds: ['ac-2'] }).map(
      (o) => o.id,
    );
    expect(ids).toEqual(['ac-1', 'ac-2']);
  });
});

describe('buildAccountNames 短名與完整識別', () => {
  it('唯一短名不重複平台，完整名稱可用於表單和輔助名稱', () => {
    expect(buildAccountNames(platforms, identity).get('ac-1')).toEqual({
      full: 'Apex Trader Funding · Apex 50K #1', short: 'Apex 50K #1', withinPlatform: 'Apex 50K #1',
    });
  });

  it('翻譯後撞名和封存帳戶也納入比對，平台內的序號不會消失', () => {
    const names = buildAccountNames([
      { id: 'p', name: '台北', accounts: [{ id: 'a', name: '一' }, { id: 'b', name: '壹' }] },
      { id: 'q', name: '新竹', accounts: [{ id: 'c', name: '一', archivedAt: '2026-01-01' }] },
    ], (n) => n === '壹' ? '一' : n);
    expect([...names.values()].map(n => n.short)).toEqual(['台北 · 一 (1)', '台北 · 一 (2)', '新竹 · 一']);
    expect(names.get('b')?.withinPlatform).toBe('一 (2)');
  });

  it('不會把帳戶名稱中的分隔符誤當平台，也不能與別人的全名混淆', () => {
    const names = buildAccountNames([
      { id: 'p', name: '甲', accounts: [{ id: 'a', name: '小額' }, { id: 'b', name: '甲 · 小額' }] },
      { id: 'q', name: '乙 · 丙', accounts: [{ id: 'c', name: '小額' }, { id: 'd', name: '測試 · 01' }] },
    ], identity);
    expect(names.get('a')?.short).toBe('甲 · 小額');
    expect(names.get('b')?.short).toBe('甲 · 甲 · 小額');
    expect(names.get('d')?.short).toBe('測試 · 01');
    expect(new Set([...names.values()].map(n => n.short)).size).toBe(4);
  });
});
