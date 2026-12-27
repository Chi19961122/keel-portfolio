import type { Platform } from '@/types/trade';

/** 帳戶選項：`id` 供送出用、`label` 供畫面顯示（`平台 · 帳戶`，與 Topbar 帳戶切換器同格式）。 */
export interface AccountOption {
  id: string;
  label: string;
}

export interface AccountNames {
  full: string;
  short: string;
  withinPlatform: string;
}

/** 頁首只在全域唯一時省略平台。選單和設定已分組，保留同名序號即可。 */
export function buildAccountNames(platforms: Platform[], displayName: (name: string) => string) {
  const options = buildAccountOptions(platforms, displayName);
  const fullNames = new Map(options.map(({ id, label }) => [id, label]));
  const key = (name: string) => name.trim().normalize('NFKC').toLowerCase();
  const occupied = new Set(options.map(({ label }) => key(label)));
  const repeated = new Set<string>();
  const seen = new Set<string>();
  for (const platform of platforms) {
    for (const account of platform.accounts) {
      const name = key(displayName(account.name));
      if (seen.has(name)) repeated.add(name);
      seen.add(name);
    }
  }

  const names = new Map<string, AccountNames>();
  for (const platform of platforms) {
    const prefix = displayName(platform.name) + ' · ';
    for (const { id, name } of platform.accounts) {
      const full = fullNames.get(id)!;
      const withinPlatform = full.slice(prefix.length);
      const raw = displayName(name);
      const label = key(raw);
      const short = !label || raw !== withinPlatform || repeated.has(label) || occupied.has(label) ? full : raw;
      names.set(id, { full, short, withinPlatform });
    }
  }
  return names;
}

/**
 * 攤平 `platforms` 成「平台 · 帳戶」的顯示選項清單，供交易表單的帳戶選擇器與交易列表的
 * 帳戶欄共用（單一權威，避免兩處各自拼字串而格式漂移）。**回傳的 label 保證唯一**
 * （見 `disambiguateLabels`），但這件事現在只影響「好不好讀」——選帳戶的正確性走
 * `id`，不走 `label`（見 `Dropdown` 元件的架構註解）。呼叫端不必也不該自行處理撞名。
 *
 * `displayName`：平台／帳戶名稱的顯示轉換（呼叫端注入，通常是依語言查 `NAME_TRANSLATIONS`
 * 的函式）——刻意不在這個純函式裡直接依賴 `@/store` 或 `@/i18n`，維持 `lib/` 無 React／
 * 狀態管理相依的慣例，也讓這裡可以脫離 Zustand／i18next 單獨單元測試。
 */
export function buildAccountOptions(
  platforms: Platform[],
  displayName: (name: string) => string,
  filter: AccountOptionFilter = {},
): AccountOption[] {
  const keep = new Set(filter.keepIds ?? []);
  const raw = platforms.flatMap((p) =>
    p.accounts
      .filter((a) => !filter.excludeArchived || !a.archivedAt || keep.has(a.id))
      .map((a) => ({
        id: a.id,
        label: `${displayName(p.name)} · ${displayName(a.name)}`,
      })),
  );
  return disambiguateLabels(raw);
}

/**
 * 帳戶選項的過濾條件。預設不過濾（交易列表的帳戶欄、`findAccountLabel` 都要能解到封存帳戶）；
 * 只有「新增／編輯記錄」類的選擇器才傳 `excludeArchived`，避免新資料誤記到已封存帳戶。
 * `keepIds` 是例外：正在編輯的那筆記錄原本所屬的帳戶即使已封存也要留著，否則會被誤判成「帳戶已刪除」。
 */
export interface AccountOptionFilter {
  excludeArchived?: boolean;
  keepIds?: string[];
}

/** 固定點消歧最多嘗試幾輪（見 `disambiguateLabels` 註解的收斂說明與保底邏輯）。 */
const MAX_DISAMBIGUATION_PASSES = 20;

/**
 * label 消歧（#22 verify-account 驗收 REFUTED 的修正，第三輪架構裁定）：資料庫不擋帳戶
 * 同名（同一 firm 可以有兩個「50K」帳戶，見 `database/DATABASE_SCHEMA.md`「一 firm 可多
 * 帳號」），組出來的「平台 · 帳戶」字串因此可能撞名——不只是同平台同名帳戶，兩個同名
 * 平台各自同名帳戶組出來的字串一樣會撞（例如兩個都叫「Apex」的平台，各自都有一個「50K」帳戶）。
 *
 * **這件事現在不再是選帳戶正確性的防線**（那個角色移交給 `Dropdown` 的值型 API——
 * 選擇走 `id`，`Array.find(label 反查 id)` 這個模式已經從所有呼叫端清除，grep 確認歸零）。
 * 這裡消歧唯一的責任是「讓下拉選單與稽核欄讀得出兩個帳戶不是同一個」——但既然帳戶名稱
 * 是自由文字（`EditableName.commit` 只 `trim()`，不擋任何內容），使用者可以手動把某個帳戶
 * 取名成剛好等於「另一個帳戶消歧後會產生的字串」（例如兩個帳戶都叫「50K」、第三個帳戶
 * 手動取名「50K (1)」——消歧演算法一輪加完尾碼後，其中一個「50K」會變成「50K (1)」，
 * 正好撞上第三個帳戶原本就有的「50K (1)」）。單輪加尾碼擋不住這種連鎖撞名（這正是驗收者
 * 第二輪抓到的反例），所以改成**固定點迭代**：每一輪重新統計目前的字串，仍有撞名就對
 * 那些成員再疊加一次序號尾碼，直到全部唯一為止。
 *
 * 序號尾碼（而非帳戶 id 短碼，後端由 `Guid.NewGuid()` 產生，如 `a3f9c21b`）在畫面上讀得懂，
 * id 短碼只是一串沒有意義的雜湊——但序號無法「證明」不會被使用者的自由文字撞到，所以保留
 * `MAX_DISAMBIGUATION_PASSES` 輪的安全上限；理論上刻意構造的連鎖撞名（例如使用者存心把
 * 帳戶取名成消歧演算法每一輪會吐出的下一個字串）可能在有限輪內仍不收斂，此時**保底**改掛
 * 帳戶 id（`id` 是主鍵，不可能再撞）——唯一性優先於好看，但這只在真人刻意找碴時才會觸發，
 * 一般情境（甚至一般的手動撞名）都會在 1–2 輪內收斂成乾淨的「(序號)」尾碼。
 */
function disambiguateLabels(options: AccountOption[]): AccountOption[] {
  let labels = options.map((o) => o.label);

  for (let pass = 0; pass < MAX_DISAMBIGUATION_PASSES; pass++) {
    const counts = new Map<string, number>();
    for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
    if ([...counts.values()].every((c) => c === 1)) break;

    const seenSoFar = new Map<string, number>();
    labels = labels.map((label) => {
      if ((counts.get(label) ?? 0) <= 1) return label;
      const seq = (seenSoFar.get(label) ?? 0) + 1;
      seenSoFar.set(label, seq);
      return `${label} (${seq})`;
    });
  }

  // 保底：上面的迭代仍留下撞名（理論邊界情況，見上方註解）就直接掛 id，強制唯一。
  const finalCounts = new Map<string, number>();
  for (const label of labels) finalCounts.set(label, (finalCounts.get(label) ?? 0) + 1);
  labels = labels.map((label, i) => ((finalCounts.get(label) ?? 0) > 1 ? `${label} · ${options[i].id}` : label));

  return options.map((o, i) => ({ id: o.id, label: labels[i] }));
}

/**
 * 依 `accountId` 找出顯示標籤；找不到時回傳 `null`（帳戶可能已被刪除），
 * 呼叫端應顯示「—」而不是編造或省略。吃 `buildAccountOptions` 已消歧的結果，
 * 撞名帳戶各自能被算出唯一、可分辨的標籤。
 */
export function findAccountLabel(
  accountId: string,
  platforms: Platform[],
  displayName: (name: string) => string,
): string | null {
  return buildAccountOptions(platforms, displayName).find((o) => o.id === accountId)?.label ?? null;
}
