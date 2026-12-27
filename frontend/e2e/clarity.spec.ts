import { chooseOption } from './chooseOption';
import { expect, test } from '@playwright/test';

test('頁首短名保留完整可讀名稱，多戶計數與帳戶設定採同一套標記', async ({ page }) => {
  await page.goto('/settings');
  const header = page.getByRole('banner');
  const selected = header.getByRole('button', { name: 'Apex Trader Funding · Apex 50K #1', exact: true });
  await expect(selected).toHaveText('Apex 50K #1');
  const group = page.getByRole('main').getByRole('group', { name: 'Apex Trader Funding', exact: true });
  const tile = group.getByRole('button', { name: /Apex 50K #1/ });
  await expect(tile).toHaveAccessibleName(/Funded.*Active/);
  await expect(tile.getByRole('img')).toHaveCount(2);
  const paths = await tile.locator('svg path').evaluateAll(ns => ns.map(n => n.getAttribute('d')));
  await selected.click();
  const account = header.getByRole('button', { name: /Apex 50K #1.*Funded.*Active/ });
  await expect(account.getByRole('img')).toHaveCount(2);
  expect(await account.locator('[role=img] path').evaluateAll(ns => ns.map(n => n.getAttribute('d')))).toEqual(paths);
  await header.getByRole('button', { name: 'Select all visible (7)' }).click();
  await page.keyboard.press('Escape');
  const multiple = header.getByRole('button', { name: '7 accounts selected' });
  await expect(multiple).toBeFocused();
  await expect(multiple).toHaveText('7');
  await page.setViewportSize({ width: 320, height: 710 });
  await multiple.click();
  const sheet = page.getByRole('dialog', { name: 'Switch account' });
  await sheet.getByRole('button', { name: 'Only Apex Trader Funding · Apex 50K #1' }).click();
  await expect(selected).toBeFocused();
  await expect(selected).toHaveText('Apex 50K #1');
});

test('只有可視區縮小的手機也能在筆記面板續寫長文，不捲動底下的交易清單', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/trades');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Open journal', exact: true }).first().click();
  const entry = page.getByRole('dialog').getByRole('textbox', { name: 'Trade notes' });
  await expect(entry).toBeEditable();
  await expect(entry).toBeFocused();
  const pageScroll = () => main.evaluate(el => [el.scrollTop, window.scrollY]);
  const before = await pageScroll();
  const resize = (height: number) => page.evaluate(h => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, 'height', { configurable: true, value: h });
    viewport.dispatchEvent(new Event('resize'));
  }, height);
  await resize(294);
  await expect.poll(() => entry.evaluate(el => el.getBoundingClientRect().top + 3 * parseFloat(getComputedStyle(el).lineHeight))).toBeLessThanOrEqual(294);
  for (let i = 0; i < 22; i++) {
    if (i) await page.keyboard.press('Enter');
    await page.keyboard.insertText('第' + (i + 1) + '行');
  }
  await expect.poll(() => entry.evaluate(el => {
    const r = getSelection()?.getRangeAt(0).getBoundingClientRect();
    return !!r?.height && r.bottom <= 294 && el.contains(document.elementFromPoint(r.left - 1, r.top + 2));
  })).toBe(true);
  await resize(844);
  await expect(page.locator('[data-note-occluded]')).toHaveCount(0);
  await expect(entry).toContainText('第22行');
  expect(await pageScroll()).toEqual(before);
});

for (const kind of ['trade', 'daily']) {
  test(`小高度書寫保留至少三行，鍵盤收起後仍可選原有操作 · ${kind}`, async ({ page }) => {
    const trade = kind === 'trade';
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(trade ? '/trades' : '/day/2026-01-08');
    const trigger = page.getByRole('button', { name: trade ? 'Open journal' : 'Write daily summary', exact: true }).first();
    await trigger.click();
    const dialog = page.getByRole('dialog');
    const entry = dialog.getByRole('textbox', { name: trade ? 'Trade notes' : 'Daily notes' });
    await expect(entry).toBeEditable();
    await expect(entry).toBeFocused();
    await page.setViewportSize({ width: 390, height: 294 });
    await page.keyboard.insertText('確認進場條件');
    await expect.poll(() => entry.evaluate(el => {
      const editor = el.getBoundingClientRect();
      const body = el.closest('[data-sheet-scroll]')!.getBoundingClientRect();
      const height = Math.min(body.bottom, editor.bottom) - Math.max(body.top, editor.top);
      return height / parseFloat(getComputedStyle(el).lineHeight);
    })).toBeGreaterThanOrEqual(3);
    await expect(entry).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('再檢查一次');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(entry).toContainText('再檢查一次');
    const target = trade ? dialog.getByRole('tab', { name: 'Emotions' }) : dialog.getByRole('button', { name: 'Calm' });
    await expect(target).toBeInViewport();
    await target.click();
    await expect(target).toHaveAttribute(trade ? 'aria-selected' : 'aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  });
}

test('多戶辨識用短名，讀屏、搜尋及交易選擇保留完整平台名稱', async ({ page }) => {
  await page.goto('/funding');
  const main = page.getByRole('main');
  await page.getByRole('button', { name: 'Apex Trader Funding · Apex 50K #1', exact: true }).click();
  await page.getByRole('button', { name: 'Select all visible (7)' }).click();
  await page.keyboard.press('Escape');
  const full = 'Apex Trader Funding · Apex 50K #1';
  const account = main.getByRole('cell', { name: full, exact: true }).first();
  const short = /Apex 50K #1/;
  await main.getByRole('searchbox').fill('Trader Funding');
  await expect(account).toBeVisible();
  await expect(account.getByText('Apex 50K #1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Trade Log', exact: true }).click();
  await expect(account).toBeVisible();
  await expect(account.getByText('Apex 50K #1', { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const card = main.getByRole('listitem').filter({ hasText: short }).first();
  await expect(card.getByText('Apex 50K #1', { exact: true })).toBeVisible();
  const edit = card.getByRole('button', { name: 'Edit trade' });
  await expect(edit).toHaveAccessibleDescription(/Apex Trader Funding · Apex 50K #1/);
  await edit.click();
  await expect(page.getByRole('dialog').getByRole('combobox', { name: 'Account' })).toHaveText(full);
});

test('從交易開筆記可直接寫，檢討勾選有圖形回饋且可復原', async ({ page }) => {
  await page.goto('/trades');
  const trigger = page.getByRole('main').getByRole('button', { name: 'Open journal', exact: true }).first();
  await trigger.click();
  const dialog = page.getByRole('dialog');
  const entry = dialog.getByRole('textbox', { name: 'Trade notes' });
  await expect(entry).toBeEditable();
  await expect(entry).toBeFocused();
  await page.keyboard.type('Morning.');
  await expect(entry).toContainText('Morning.');
  const items = dialog.getByRole('group', { name: 'Mistake Review' });
  const mistake = items.getByRole('button', { name: 'Chased entry', exact: true });
  await expect(mistake).toHaveAttribute('aria-pressed', 'false');
  const marker = mistake.locator('svg');
  await expect(marker).toBeHidden();
  await mistake.click();
  await expect(mistake).toHaveAttribute('aria-pressed', 'true');
  await expect(marker).toBeVisible();
  await mistake.press('Space');
  await expect(mistake).toHaveAttribute('aria-pressed', 'false');
  await expect(marker).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

for (const width of [320, 1280]) {
  test(`日覆盤放大可接著打字、返回後保留原稿和焦點 · ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 783 });
    await page.goto('/day/2026-01-07');
    const main = page.getByRole('main');
    const notes = main.getByRole('textbox', { name: 'Daily notes' });
    const enlarge = main.getByRole('button', { name: 'Write daily summary' });
    await expect(notes).toBeEditable();
    await notes.fill('First line.');
    await enlarge.click();
    const dialog = page.getByRole('dialog');
    const expanded = dialog.getByRole('textbox', { name: 'Daily notes' });
    await expect(expanded).toHaveText('First line.');
    await expect(expanded).toBeFocused();
    await page.keyboard.type(' Next.');
    await expect(expanded).toHaveText('First line. Next.');
    const moods = dialog.getByRole('group', { name: "Today's overall mood" });
    await expect(moods.getByRole('button')).toHaveCount(6);
    await moods.getByRole('button', { name: 'Calm' }).click();
    await expect(moods.getByRole('button', { name: 'Calm', pressed: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(enlarge).toBeFocused();
    await expect(notes).toHaveText('First line. Next.');
    await expect(main.getByRole('button', { name: 'Calm', pressed: true })).toBeVisible();
    await expect(main.getByRole('heading', { name: 'Daily Summary' })).toHaveCount(1);
  });
}

test('新增交易從缺少的欄位開始，預選的商品可直接鍵入進場價，多戶先選擇帳戶', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 690 });
  await page.goto('/trades');
  await page.getByRole('button', { name: /Edit trade/ }).first().waitFor();
  await page.getByRole('button', { name: 'Add trade', exact: true }).click();
  const form = page.getByRole('dialog');
  const entry = form.getByRole('spinbutton', { name: 'Entry', exact: true });
  await expect(entry).toBeFocused();
  await expect(entry).toBeInViewport();
  await page.keyboard.type('56.25');
  await expect(entry).toHaveValue('56.25');
  await page.keyboard.press('Tab');
  await expect(form.getByRole('spinbutton', { name: 'Exit', exact: true })).toBeFocused();
  await entry.fill('');
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 820 });
  await page.getByRole('button', { name: 'Apex Trader Funding · Apex 50K #1', exact: true }).click();
  await page.getByRole('button', { name: 'Select all visible (7)' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '+ Add Trade', exact: true }).click();
  const account = form.getByRole('combobox', { name: 'Account' });
  await expect(account).toBeFocused();
  await expect(account).toContainText('Select account');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('listbox', { name: 'Account' })).toBeVisible();
});

test('帳目以方向和分位即時預覽，單戶先輸金額，多戶不猜帳戶', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/funding');
  const add = page.getByRole('button', { name: 'Add Transaction', exact: true });
  const form = page.getByRole('dialog');
  const amount = form.getByRole('spinbutton', { name: 'Amount' });
  const type = form.getByRole('combobox', { name: 'Type' });
  await add.click();
  await expect(amount).toBeFocused();
  await expect(form.locator('output')).toHaveText('−$');
  await amount.fill('20.05');
  await expect(form.locator('output')).toHaveText('-$20.05');
  await chooseOption(type, 'payout');
  await expect(form.locator('output')).toHaveText('+$20.05');
  await expect(amount).toHaveValue('20.05');
  await amount.fill('-1');
  await expect(amount).toHaveAttribute('aria-invalid', 'true');
  await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
  await expect(form.locator('output')).toHaveCount(0);
  await amount.fill('');
  await chooseOption(type, 'eval_fee');
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.getByRole('button', { name: 'Apex Trader Funding · Apex 50K #1', exact: true }).click();
  await page.getByRole('button', { name: 'Select all visible (7)' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('main').getByRole('button', { name: /Add Transaction/ }).click();
  const account = form.getByRole('combobox', { name: 'Account' });
  await expect(account).toBeFocused();
  await expect(account).toHaveAttribute('value', '');
  await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('從報表直接補交易時間，兩圖各依有效欄位更新，帳載損益不變', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 13));
  await page.goto('/reports');
  const main = page.getByRole('main');
  const hours = main.getByRole('region', { name: 'Entry Hour Analysis' });
  const holding = main.getByRole('region', { name: 'Holding Time Distribution' });
  const entry = hours.getByRole('button', { name: /^Edit entry time/ });
  const missing = holding.getByRole('button', { name: /^Edit (entry|exit) time/ });
  const dialog = page.getByRole('dialog');
  const metrics = main.getByRole('group', { name: 'Report metrics' });
  const booked = metrics.getByText('Recorded P&L', { exact: true }).locator('..');
  const before = (await booked.innerText()).match(/[+-]?\$[\d,.]+/)![0];
  await expect(entry).toBeVisible();
  await expect(entry).toContainText('0 / 24');
  await expect(missing).toContainText('0 / 24');
  await expect(hours).toHaveAccessibleDescription('No entry times recorded.');
  await expect(holding).toHaveAccessibleDescription('No trades with both entry and exit times.');
  const trade = await entry.locator('time').getAttribute('datetime');
  await entry.press('Enter');
  const open = dialog.getByLabel('Entry time (optional)', { exact: true });
  const close = dialog.getByLabel('Exit time (optional)', { exact: true });
  await expect(open).toBeFocused();
  await open.fill('08:30');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(entry).toContainText('1 / 24');
  await expect(hours).not.toHaveAttribute('aria-description');
  await expect(missing).toHaveAccessibleName(/^Edit exit time/);
  await expect(missing.locator('time')).toHaveAttribute('datetime', trade!);
  await page.setViewportSize({ width: 320, height: 720 });
  await missing.click();
  await expect(close).toBeFocused();
  await expect(open).toHaveValue('08:30');
  await close.fill('09:00');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(missing).toContainText('1 / 24');
  await expect(holding).toContainText('30m');
  await expect(entry).toContainText('1 / 24');
  await page.setViewportSize({ width: 1280, height: 840 });
  await expect(booked).toContainText(before);
});

test('權益數字可直接定位每筆累計的高低點與期末，不因四捨五入選錯點', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 13));
  await page.goto('/');
  const curve = page.getByRole('region', { name: 'Equity Curve' });
  const slider = curve.getByRole('slider');
  const at = curve.locator('data');
  const end = Number(await slider.getAttribute('max'));
  const values: number[] = [];
  await slider.press('Home');
  for (let i = 0; i <= end; i++) {
    if (i) await slider.press('ArrowRight');
    values.push(Number(await at.getAttribute('value')));
  }
  const max = curve.getByRole('button', { name: /^High ·/ });
  const min = curve.getByRole('button', { name: /^Low ·/ });
  const current = curve.getByRole('button', { name: /^Current ·/ });
  for (const [button, index] of [[max, values.indexOf(Math.max(...values))], [min, values.indexOf(Math.min(...values))], [current, end]] as const) {
    await button.press('Enter');
    await expect(slider).toHaveValue(String(index));
    await expect(at).toHaveAttribute('value', String(values[index]));
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
  await page.setViewportSize({ width: 320, height: 740 });
  await max.click();
  await expect(slider).toHaveValue(String(values.indexOf(Math.max(...values))));
  expect(await curve.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('報表以全部交易起訖顯示分析範圍，跨週不改，R 分母可核對，多帳戶仍列出來源', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 13));
  await page.goto('/reports');
  const main = page.getByRole('main');
  const all = main.getByRole('heading', { name: /All.time.*2026/i });
  await expect(all.locator('time')).toHaveCount(2);
  const dateValues = () => all.locator('time').evaluateAll(nodes => nodes.map(node => node.getAttribute('datetime')!));
  const period = await dateValues();
  expect(period[0] < period[1]).toBe(true);
  await expect(all).toContainText(period.join(' – '));
  await main.getByRole('button', { name: 'Previous week' }).click();
  expect(await dateValues()).toEqual(period);
  const basis = main.locator('summary').filter({ hasText: '1R' });
  await expect(basis).toHaveText(/1R ≈ \$\d+\.\d{2}/);
  await basis.press('Enter');
  await expect(main.getByText(/Buckets use unrounded R/)).toBeVisible();
  await page.getByRole('button', { name: 'Apex Trader Funding · Apex 50K #1', exact: true }).click();
  await page.getByRole('button', { name: 'Select all visible (7)' }).click();
  await page.keyboard.press('Escape');
  const selected = main.locator('summary').filter({ hasText: /7 accounts/ });
  await selected.press('Space');
  const accounts = selected.locator('..').getByRole('list');
  await expect(accounts.getByRole('listitem')).toHaveCount(7);
  await expect(accounts.getByText('Apex Trader Funding · Apex 50K #1', { exact: true })).toBeVisible();
  await expect(accounts.getByText('Lucid Trading · Lucid 50K Eval', { exact: true })).toBeVisible();
  for (const name of ['Entry Hour Analysis', 'Holding Time Distribution']) {
    const chart = main.getByRole('region', { name });
    await expect(chart.getByRole('button', { name: /^Edit entry time/ })).toContainText('Apex Trader Funding · Apex 50K #1');
  }
});

test('週報連續補寫並回到進度，可切換範圍，不會複寫已完成的交易', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 9, 22, 13));
  await page.setViewportSize({ width: 320, height: 788 });
  await page.goto('/reports');
  const week = page.getByRole('region', { name: 'Weekly Review' });
  const action = week.getByRole('button', { name: /^Write next journal/ });
  const dialog = page.getByRole('dialog');
  const notes = dialog.getByRole('textbox', { name: 'Trade notes' });
  await expect(action).toBeVisible();
  const total = Number((await action.locator('strong').innerText()).split('/')[1]);
  expect(total).toBeGreaterThan(1);
  for (let i = 0; i < total; i++) {
    await expect(action).toContainText(`${i} / ${total}`);
    await expect(action).toHaveAccessibleName(/2026-10-1[2-8]/);
    await expect(action).toHaveAccessibleDescription(/Apex 50K #1/);
    const target = await action.locator('time').getAttribute('datetime');
    expect(target).toMatch(/2026-10-1[2-8]/);
    await action.press('Enter');
    // 開窗即定位，這次讀取完成後才可輸入。儲存不靠延遲，輸入立刻關窗。
    await expect(notes).toBeFocused();
    await expect(notes).toBeEditable();
    await expect(notes).toBeEmpty();
    await page.keyboard.insertText(`journal ${i + 1}`);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(week.getByRole('button', { name: /^(Write next|Review latest) journal/ })).toBeFocused();
  }
  const complete = week.getByRole('button', { name: /^Review latest journal/ });
  await expect(complete).toContainText(`${total} / ${total}`);
  await complete.click();
  await expect(notes).toHaveText(`journal ${total}`);
  await page.keyboard.press('Escape');
  await week.getByRole('button', { name: 'All time', exact: true }).click();
  await expect(action).toContainText(`${total} / 24`);
  await week.getByRole('button', { name: 'Review week' }).click();
  await expect(complete).toBeVisible();
  await week.getByRole('button', { name: 'Previous week' }).click();
  await expect(action).toContainText('0 /');
  await expect(action).toHaveAccessibleName(/2026-10-(0[5-9]|1[01])/);
  expect(await week.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('窄螢幕選取的商品常駐，清掉搜尋仍在同一欄位，保留選項與選取值', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('/trades');
  const main = page.getByRole('main');
  const symbol = main.getByRole('combobox', { name: 'Exact symbol' });
  const query = main.getByRole('searchbox');
  await symbol.click();
  await expect(page.getByRole('option').first()).toHaveText('All symbols');
  await symbol.press('Escape');
  await chooseOption(symbol, 'MNQ');
  await query.fill('trend');
  await main.getByRole('button', { name: 'Clear search', exact: true }).click();
  await expect(query).toBeFocused();
  await expect(query).toHaveValue('');
  await expect(symbol).toHaveAttribute('value', 'MNQ');
  await expect(symbol.locator('..').getByText('MNQ', { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(main.getByRole('button', { name: 'Clear search', exact: true })).toHaveCount(0);
  await chooseOption(symbol, '');
  await expect(main.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);
  expect(await main.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});

test('手動切換方向或標籤能原位取消，Escape 清掉查詢仍保留精確商品', async ({ page }) => {
  await page.goto('/trades');
  const main = page.getByRole('main');
  const side = main.getByRole('group', { name: 'Side', exact: true });
  const long = side.getByRole('button', { name: 'Long' });
  const tag = main.getByRole('group', { name: 'Strategies', exact: true }).getByRole('button').nth(1);
  const symbol = main.getByRole('combobox', { name: /Exact symbol/ });
  const query = main.getByRole('searchbox');
  await long.click();
  await tag.click();
  await expect(long).toHaveAttribute('aria-pressed', 'true');
  await expect(tag).toHaveAttribute('aria-pressed', 'true');
  await long.press('Space');
  await expect(side.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(tag).toHaveAttribute('aria-pressed', 'true');
  await tag.click();
  await expect(tag).toHaveAttribute('aria-pressed', 'false');
  await chooseOption(symbol, 'MNQ');
  await query.fill('zzzz');
  await query.press('Escape');
  await expect(query).toBeFocused();
  await expect(query).toHaveValue('');
  await expect(symbol).toHaveAttribute('value', 'MNQ');
  await expect(main.getByRole('row').nth(1)).toContainText('MNQ');
});

test('分位帳載警告與排序說明可原位核對，表頭保留鍵盤排序和欄名', async ({ page }) => {
  await page.goto('/trades');
  const main = page.getByRole('main');
  const warning = main.getByRole('note');
  const summary = warning.locator('summary');
  await expect(summary).toContainText(/24/);
  await expect(summary).toContainText('Fees unknown');
  await expect(warning.getByText(/Original P&L kept/)).toBeHidden();
  await summary.press('Enter');
  await expect(warning.getByText(/Original P&L kept/)).toBeVisible();
  await summary.press('Space');
  await expect(warning.getByText(/Original P&L kept/)).toBeHidden();
  const pnl = main.getByRole('columnheader', { name: 'P&L' });
  await pnl.getByRole('button').press('Enter');
  await expect(pnl).toHaveAttribute('aria-sort', 'ascending');
  const rate = main.getByRole('img', { name: 'Win Rate', exact: true });
  await expect(rate).toBeVisible();
  await expect(rate.locator('..')).toContainText('%');
  await page.getByRole('button', { name: 'Reports', exact: true }).click();
  const marks = main.getByRole('note').filter({ hasText: 'Fees unknown' });
  await expect(marks.locator('summary')).toContainText('Estimated order');
  await marks.locator('summary').click();
  await expect(marks.getByText(/UTC day-end/)).toBeVisible();
});

test('點帳本金額切換費用或出金，維持月份、搜尋和分組，手機再按一次復原', async ({ page }) => {
  await page.goto('/funding');
  const main = page.getByRole('main');
  const totals = main.getByRole('group', { name: 'Funding totals' });
  const fees = totals.getByRole('button', { name: 'Total Cost', exact: true });
  const payouts = totals.getByRole('button', { name: 'Total Payout', exact: true });
  const invested = await fees.locator('data').innerText();
  const received = await payouts.locator('data').innerText();
  const all = await main.locator('tbody tr').count();
  await expect(main.getByRole('columnheader', { name: 'Account' })).toHaveCount(0);
  await fees.click();
  await expect(fees).toHaveAttribute('aria-pressed', 'true');
  await expect(main.getByRole('combobox', { name: 'Transaction type' })).toHaveAttribute('value', 'costs');
  await expect(fees).toContainText(invested);
  const n = await main.locator('tbody tr').count();
  expect(n).toBeGreaterThan(0);
  await payouts.press('Enter');
  await expect(fees).toHaveAttribute('aria-pressed', 'false');
  await expect(payouts).toHaveAttribute('aria-pressed', 'true');
  await expect(payouts).toContainText(received);
  await expect(main.locator('tbody tr')).toHaveCount(all - n);
  await payouts.click();
  await expect(main.locator('tbody tr')).toHaveCount(all);
  const month = main.getByRole('combobox', { name: 'Transaction month' });
  await chooseOption(month, { index: 1 });
  const date = (await month.getAttribute('value'))!;
  await main.getByRole('button', { name: 'By Month' }).click();
  const search = main.getByRole('searchbox');
  await search.fill('Apex');
  await page.setViewportSize({ width: 320, height: 710 });
  await expect(month).toBeHidden();
  await fees.click();
  await expect(fees).toHaveAttribute('aria-pressed', 'true');
  await expect(main.getByText('No matching transactions')).toBeVisible();
  await expect(totals).not.toContainText('$0.00');
  await fees.click();
  await expect(fees).toHaveAttribute('aria-pressed', 'false');
  await expect(main.getByRole('button', { name: 'By Month' })).toHaveAttribute('aria-pressed', 'true');
  await main.getByRole('button', { name: /Filters/ }).click();
  await expect(month).toHaveAttribute('value', date);
  await expect(main.getByRole('listitem').locator('time')).toHaveAttribute('datetime', date + '-12');
  await expect(search).toHaveValue('Apex');
  await expect(main.getByRole('combobox', { name: 'Transaction type' })).toHaveAttribute('value', '');
  expect(await main.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
});

test('多帳戶流水可識別所屬帳戶，依帳戶分組後表頭只出現一次', async ({ page }) => {
  await page.goto('/funding');
  const main = page.getByRole('main');
  await page.getByRole('button', { name: 'Apex Trader Funding · Apex 50K #1', exact: true }).click();
  await page.getByRole('button', { name: 'Select all visible (7)' }).click();
  await page.keyboard.press('Escape');
  await expect(main.getByRole('columnheader', { name: 'Account' })).toBeVisible();
  const rows = main.locator('tbody tr');
  await expect(rows).toHaveCount(15);
  await expect(rows.filter({ hasText: 'Lucid 50K Eval' }).first()).toBeVisible();
  await main.getByRole('button', { name: 'By Account' }).click();
  await expect(main.getByRole('columnheader', { name: 'Account' })).toHaveCount(0);
  await expect(main.getByRole('heading', { name: 'Lucid Trading · Lucid 50K Eval' })).toBeVisible();
  await expect(rows).toHaveCount(15);
});
