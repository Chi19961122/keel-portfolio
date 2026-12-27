import { test, expect, type Page, type ConsoleMessage } from '@playwright/test';

/**
 * 最小冒煙測試（mock 模式，結構債 backlog #1 / ENGINEERING_SYSTEM 1.3）。
 * 涵蓋：任意帳密登入 → 六頁切換載入且 console 無 error → 新增交易可讀回 →
 * 開 Journal 打字、關閉重開內容仍在。
 *
 * 選擇器策略：優先用可存取性角色與可見文字（EN 為預設語言），
 * 避免脆弱的 CSS module 類名路徑。
 */

// 六個主導覽分頁（EN 文案，對齊 i18n en.json 的 nav.*）。
const NAV_ITEMS = ['Dashboard', 'Trade Log', 'Calendar', 'Journal', 'Reports', 'Settings'] as const;

/**
 * 收集 console error 與 pageerror。
 * allowlist：目前為空——若出現已知無害訊息再逐條加入並註明理由。
 */
function collectConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  const isAllowlisted = (_text: string) => false; // allowlist（目前無）
  page.on('console', (msg: ConsoleMessage) => {
    if (msg.type() === 'error' && !isAllowlisted(msg.text())) errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err: Error) => {
    if (!isAllowlisted(err.message)) errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

/**
 * 驗證登入流程。mock 模式預設已登入示範使用者（authStore.initialState），
 * 因此先由使用者選單登出，露出登入卡後再以任意帳密登入。
 */
async function login(page: Page) {
  await page.goto('/');

  // 預設已登入（示範使用者 Keel Demo，頭像縮寫 KD）→ 先登出。
  const avatar = page.getByRole('button', { name: 'User menu · KD', exact: true });
  await expect(avatar).toBeVisible();
  await avatar.click();
  await page.getByRole('button', { name: 'Log Out', exact: true }).click();

  // 登入卡：任意帳密登入。
  await page.getByLabel('Email').fill('smoke@e2e.test');
  await page.getByLabel('Password', { exact: true }).fill('whatever123');
  await page.getByRole('button', { name: 'Log In', exact: true }).click();

  // 登入成功：主導覽的 Dashboard 分頁鈕出現。
  await expect(page.getByRole('button', { name: 'Dashboard', exact: true })).toBeVisible();
}

test('登入後六頁逐一切換載入，且 console 無 error', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await login(page);

  for (const item of NAV_ITEMS) {
    const navBtn = page.getByRole('button', { name: item, exact: true });
    await navBtn.click();
    // 分頁選取與樣式共用目前頁面的無障礙標記。
    await expect(navBtn).toHaveAttribute('aria-current', 'page');
    // 給該頁的 mock 查詢與圖表一點渲染時間。
    await page.waitForTimeout(150);
  }

  expect(errors, `六頁切換期間出現 console error:\n${errors.join('\n')}`).toEqual([]);
});

test('新增一筆交易後表格出現該列；開 Journal 打字、關閉重開內容仍在', async ({ page }) => {
  const errors = collectConsoleErrors(page);
  await login(page);

  // 進 Trade Log 分頁。
  await page.getByRole('button', { name: 'Trade Log', exact: true }).click();

  // 開新增交易 Modal（Symbol/Qty/Date 於新增模式已預填，只需補 Entry/Exit）。
  await page.getByRole('button', { name: '+ Add Trade' }).click();
  const addDialog = page.getByRole('dialog');
  await expect(addDialog).toBeVisible();

  // 用不易碰撞的價格值，方便定位新列。
  const entryValue = '18888.88';
  const exitValue = '18999.99';
  // desktop 版 Entry/Exit 為第一、第二個 number input（見 AddEditTradeModal 桌面版型）。
  const numberInputs = addDialog.locator('input[type="number"]');
  await numberInputs.nth(0).fill(entryValue); // Entry
  await numberInputs.nth(1).fill(exitValue); // Exit

  const saveBtn = addDialog.getByRole('button', { name: 'Save', exact: true });
  await expect(saveBtn).toBeEnabled();
  await saveBtn.click();
  await expect(addDialog).toBeHidden();

  // 新列出現在表格（新增交易日期為今天，mock store 依日期新到舊排序 → 靠前）。
  const newRow = page.getByRole('row').filter({ hasText: entryValue });
  await expect(newRow).toBeVisible();

  // 點該列先開「編輯交易」modal（ROUND v1 起桌面/手機統一行為），
  // 再按 Open Journal 切到 Journal 彈窗（編輯 modal 會先自關，全程單一 dialog）。
  await newRow.click();
  const editDialog = page.getByRole('dialog');
  await expect(editDialog).toBeVisible();
  await editDialog.getByRole('button', { name: 'Open Journal' }).click();
  const journalDialog = page.getByRole('dialog');
  await expect(journalDialog).toBeVisible();

  // Notes 為 contentEditable。等編輯器就緒（初始化 effect 於資料載入後跑，
  // 太早打字會被覆寫——見 ENGINEERING_SYSTEM 1.5），再打字。
  const editor = journalDialog.locator('[contenteditable="true"]');
  await expect(editor).toBeVisible();
  await page.waitForTimeout(400); // 讓 useJournal isFetched + 初始化 effect 完成
  const noteText = 'E2E smoke note 12345';
  await editor.click();
  await page.keyboard.type(noteText);
  await expect(editor).toContainText(noteText);

  // 等 debounce（700ms）自動儲存完成：狀態指示回到 Saved。
  await expect(journalDialog.getByText('Saved', { exact: true })).toBeVisible();

  // 關閉（Esc → Modal 卸載時 flush 未寫入變更），再重開同一列。
  await page.keyboard.press('Escape');
  await expect(journalDialog).toBeHidden();

  await newRow.click();
  const reopenedEdit = page.getByRole('dialog');
  await expect(reopenedEdit).toBeVisible();
  await reopenedEdit.getByRole('button', { name: 'Open Journal' }).click();
  const reopened = page.getByRole('dialog');
  await expect(reopened).toBeVisible();
  // 重開後內容仍在。
  await expect(reopened.locator('[contenteditable="true"]')).toContainText(noteText);

  expect(errors, `流程期間出現 console error:\n${errors.join('\n')}`).toEqual([]);
});
