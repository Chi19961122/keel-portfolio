import { expect, test, type Locator } from '@playwright/test';

async function attach(field: Locator, method: 'drop' | 'paste', count = 1) {
  await field.evaluate(async (node, args) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1920;
    canvas.height = 960;
    const image = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!)));
    const files = new DataTransfer();
    for (let i = 0; i < args.count; i++) files.items.add(new File([image], i + '.png', { type: image.type }));
    node.dispatchEvent(args.method === 'paste'
      ? new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true })
      : new DragEvent('drop', { dataTransfer: files, bubbles: true, cancelable: true }));
  }, { method, count });
}

test('單筆筆記貼上截圖、時間、階段、鍵盤標記與放大，切換寬度及重開仍保留', async ({ page }) => {
  await page.goto('/trades');
  const open = page.getByRole('main').getByRole('button', { name: 'Open journal', exact: true }).first();
  await open.click();
  const editor = page.getByRole('textbox', { name: 'Trade notes' });
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await attach(editor, 'paste');
  const review = page.getByRole('dialog', { name: 'Chart review' });
  const phase = review.getByRole('group').getByRole('button', { name: 'Entry' });
  await phase.click();
  await review.locator('input[type=time]').fill('09:42');
  await review.getByRole('button', { name: 'Mark chart' }).click();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  const text = review.getByRole('textbox', { name: 'Marker 1' });
  await expect(text).toBeFocused();
  await text.fill('K 棒 < & " 📈');
  const picture = review.locator('button > img').last();
  const size = (await picture.boundingBox())!;
  await picture.click({ position: { x: 12, y: 15 } });
  expect((await picture.boundingBox())!.width).toBeGreaterThan(size.width);
  await page.keyboard.press('Escape');
  await expect(review).toBeVisible();
  await page.setViewportSize({ width: 375, height: 745 });
  await expect(text).toHaveValue('K 棒 < & " 📈');
  await page.keyboard.press('Escape');
  await expect(review).toBeHidden();
  await expect(editor.locator('img').first()).toHaveJSProperty('naturalWidth', 1600);
  await expect(page.getByRole('dialog').getByText('Saved', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 860 });
  await open.click();
  await editor.locator('img').first().click();
  await expect(text).toHaveValue('K 棒 < & " 📈');
  await expect(phase).toHaveAttribute('aria-pressed', 'true');
  await expect(review.locator('input[type=time]')).toHaveValue('09:42');
  const pin = review.getByRole('button', { name: 'Marker 1', exact: true });
  expect(await pin.evaluate(el => el.parentElement?.style.left)).toBe('52%');
});

test('日頁拖入多圖、上限、切換與刪除，展開每日覆盤可見相同標記', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto('/day/2026-10-22');
  const editor = page.getByRole('main').getByRole('textbox', { name: 'Daily notes' });
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await attach(editor, 'drop', 5);
  const review = page.getByRole('dialog', { name: 'Chart review' });
  const thumbs = review.getByRole('navigation').getByRole('button');
  await expect(thumbs).toHaveCount(4);
  await expect(page.getByRole('alert').filter({ hasText: 'Up to 4 images' })).toBeVisible();
  await review.getByRole('button', { name: 'Back to notes' }).click({ trial: true, timeout: 1500 });
  expect(await review.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(review.getByRole('button', { name: 'Add chart' })).toBeDisabled();
  await thumbs.nth(1).click();
  await review.getByRole('button', { name: 'Mark chart' }).click();
  await review.getByRole('button', { name: /^Click the chart/ }).click();
  const text = review.getByRole('textbox', { name: 'Marker 1' });
  await text.fill('Pivot');
  await thumbs.last().click();
  await expect(text).toHaveCount(0);
  await review.getByRole('button', { name: /Delete image/i }).click();
  await review.getByRole('button', { name: 'Remove image' }).click();
  await expect(thumbs).toHaveCount(3);
  await review.getByRole('button', { name: 'Back to notes' }).click();
  await expect(editor.locator('img')).toHaveCount(3);
  await page.getByRole('button', { name: 'Write daily summary' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Open chart review' }).click();
  await thumbs.nth(1).click();
  await expect(text).toHaveValue('Pivot');
});

test('日記選檔後只剩照片也能回看，刪除最後一張會回到筆記', async ({ page }) => {
  await page.goto('/journal');
  const add = page.getByRole('main').getByRole('button', { name: 'Add chart' }).first();
  await expect(add).toBeEnabled();
  const chooser = page.waitForEvent('filechooser');
  await add.click();
  const data = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]);
  await (await chooser).setFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') });
  const review = page.getByRole('dialog', { name: 'Chart review' });
  await review.getByRole('button', { name: 'Back to notes' }).click();
  await page.getByRole('main').getByRole('button', { name: 'Open chart review' }).first().click();
  await review.getByRole('button', { name: /Delete image/i }).click();
  await review.getByRole('button', { name: 'Remove image' }).click();
  await expect(review).toBeHidden();
  await expect(add).toBeEnabled();
});

test('只在圖上記下的觀察也能從日記搜尋並回到原圖', async ({ page }) => {
  await page.goto('/trades');
  const main = page.getByRole('main');
  await main.getByRole('button', { name: 'Open journal', exact: true }).first().click();
  const editor = page.getByRole('textbox', { name: 'Trade notes' });
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await attach(editor, 'paste', 3);
  const review = page.getByRole('dialog', { name: 'Chart review' });
  const last = review.getByRole('navigation').getByRole('button').last();
  await last.click();
  await review.getByRole('button', { name: 'Mark chart' }).click();
  await review.getByRole('button', { name: /^Click the chart/ }).click();
  const text = review.getByRole('textbox', { name: 'Marker 1' });
  await text.fill('觀察量縮與回測');
  await review.getByRole('button', { name: 'Back to notes' }).click();
  await expect(page.getByRole('dialog').getByText('Saved', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('header').first().getByRole('button', { name: 'Journal', exact: true }).click();
  await main.getByRole('searchbox', { name: 'Search journal' }).fill('量縮');
  const hit = main.locator('mark').filter({ hasText: '量縮' });
  await expect(hit).toHaveCount(1);
  await hit.click();
  await expect(last).toHaveAttribute('aria-current', 'true');
  await expect(text).toHaveValue('觀察量縮與回測');
  await expect(text.locator('..')).toHaveAttribute('data-active', 'true');
  await page.keyboard.press('Escape');
  await expect(editor).toBeVisible();
  await expect(review).toBeHidden();
  await editor.locator('img').last().click();
  await expect(text).toHaveValue('觀察量縮與回測');
});

test('每日覆盤搜尋直達第二個標記，正文也符合時仍開一般筆記', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/journal');
  const main = page.getByRole('main');
  const editor = main.getByRole('textbox', { name: 'Daily notes' }).first();
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await editor.fill('開盤計畫');
  await attach(editor, 'drop', 2);
  const review = page.getByRole('dialog', { name: 'Chart review' });
  const second = review.getByRole('navigation').getByRole('button').nth(1);
  await second.click();
  for (const phrase of ['開盤計畫', '縮量  後反轉']) {
    await review.getByRole('button', { name: 'Mark chart' }).click();
    await page.keyboard.press('Enter');
    await review.getByRole('textbox').last().fill(phrase);
  }
  await review.getByRole('button', { name: 'Back to notes' }).click();
  const search = main.getByRole('searchbox', { name: 'Search journal' });
  await search.fill('縮量 後反轉');
  await main.locator('mark').filter({ hasText: '縮量 後反轉' }).first().click();
  await expect(second).toHaveAttribute('aria-current', 'true');
  await expect(review.getByRole('textbox', { name: 'Marker 2' }).locator('..')).toHaveAttribute('data-active', 'true');
  await page.keyboard.press('Escape');
  await expect(review).toBeHidden();
  const notes = page.getByRole('dialog').getByRole('textbox', { name: 'Daily notes' });
  await expect(notes).toContainText('開盤計畫');
  await page.keyboard.press('Escape');
  await expect(notes).toHaveCount(0);
  await search.fill('開盤計畫');
  await main.locator('mark').filter({ hasText: '開盤計畫' }).first().click();
  await expect(notes).toContainText('開盤計畫');
  await expect(review).toBeHidden();
});

test('手機與桌機的標記、移除不改變圖框位置，四張縮圖都能看到', async ({ page }) => {
  await page.goto('/journal');
  const editor = page.getByRole('main').getByRole('textbox', { name: 'Daily notes' }).first();
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await attach(editor, 'paste', 4);
  const review = page.getByRole('dialog', { name: 'Chart review' });
  const thumbs = review.getByRole('navigation').getByRole('button');
  const picture = review.locator('button > img').last();
  await expect(thumbs).toHaveCount(4);
  const checkPosition = async () => {
    const normal = (await picture.boundingBox())!;
    for (const name of ['Mark chart', 'Delete image']) {
      await review.getByRole('button', { name }).click();
      const current = (await picture.boundingBox())!;
      expect(Math.abs(normal.y - current.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(normal.height - current.height)).toBeLessThanOrEqual(1);
      await page.keyboard.press('Escape');
    }
  };
  for (const width of [320, 360, 390, 640, 820, 821, 900, 1040, 1041, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(thumbs.last()).toBeInViewport({ ratio: .99 });
    await expect.poll(() => review.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await checkPosition();
  }
});

test('點選價位放大、拖曳與還原，標記可移動、取消刪除並保留原文', async ({ page }) => {
  await page.goto('/journal');
  const editor = page.getByRole('main').getByRole('textbox', { name: 'Daily notes' }).first();
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await attach(editor, 'drop');
  const review = page.getByRole('dialog', { name: 'Chart review' });
  const picture = review.locator('button > img').last();
  const getRect = async () => (await picture.boundingBox())!;
  const bounds = await getRect();
  const x = bounds.x + bounds.width * .8;
  const y = bounds.y + bounds.height * .5;
  await page.mouse.click(x, y);
  const zoomed = await getRect();
  expect(zoomed.width).toBeGreaterThan(bounds.width * 2);
  expect(Math.abs(zoomed.x + zoomed.width * .8 - x)).toBeLessThanOrEqual(1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 68, y, { steps: 4 });
  await page.mouse.up();
  expect(Math.abs((await getRect()).x - zoomed.x - 68)).toBeLessThanOrEqual(1);
  await review.getByRole('button', { name: 'Fit chart', exact: true }).click();
  await review.getByRole('button', { name: 'Mark chart' }).click();
  await page.mouse.click(bounds.x + 3, bounds.y + 4);
  const pin = review.getByRole('button', { name: 'Marker 1', exact: true });
  const text = review.getByRole('textbox', { name: 'Marker 1' });
  await text.fill('第一根');
  const label = (await pin.boundingBox())!;
  expect(label.x).toBeGreaterThanOrEqual(bounds.x);
  expect(label.y).toBeGreaterThanOrEqual(bounds.y);
  await pin.hover();
  await page.mouse.down();
  await page.mouse.move(label.x + label.width / 2 + 110, label.y + label.height / 2 + 80, { steps: 8 });
  await page.mouse.up();
  const metadata = async () => JSON.parse((await editor.locator('img').getAttribute('data-review'))!);
  const after = (await metadata()).pins[0];
  expect(Math.abs(after.x * bounds.width - 113)).toBeLessThan(2);
  expect(Math.abs(after.y * bounds.height - 84)).toBeLessThan(2);
  await pin.press('ArrowDown');
  expect((await metadata()).pins[0].y).toBeCloseTo(after.y + .02);
  await review.getByRole('button', { name: 'Remove marker 1' }).click();
  await expect(pin).toHaveCount(0);
  await review.getByRole('button', { name: 'Undo' }).click();
  await expect(text).toHaveValue('第一根');
  await review.getByRole('button', { name: 'Locate marker 1' }).click();
  await pin.click();
  await expect(text).toBeFocused();
});

test('文字中貼圖後游標接在原處，重開回到最近一張，快速輸入關窗仍會儲存', async ({ page }) => {
  await page.goto('/trades');
  const open = page.getByRole('main').getByRole('button', { name: 'Open journal', exact: true }).first();
  await open.click();
  const editor = page.getByRole('textbox', { name: 'Trade notes' });
  await editor.fill('左右');
  await editor.evaluate(el => window.getSelection()?.collapse(el.firstChild!, 1));
  await attach(editor, 'paste', 2);
  const review = page.getByRole('dialog', { name: 'Chart review' });
  const second = review.getByRole('navigation').getByRole('button').nth(1);
  await second.click();
  await review.getByRole('button', { name: 'Back to notes' }).click();
  await expect(editor).toBeFocused();
  await page.keyboard.insertText('中');
  await expect(editor).toHaveText('左中右');
  await page.getByRole('button', { name: 'Open chart review' }).click();
  await expect(second).toHaveAttribute('aria-current', 'true');
  await review.getByRole('button', { name: 'Mark chart' }).click();
  await page.keyboard.press('Enter');
  const note = review.getByRole('textbox', { name: 'Marker 1' });
  await note.fill('打字');
  await note.fill('快速輸入 <> & " 最後一字');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();
  await open.click();
  await editor.locator('img').nth(1).click();
  await expect(note).toHaveValue('快速輸入 <> & " 最後一字');
  await review.getByRole('navigation').getByRole('button').first().click();
  await expect(note).toHaveCount(0);
});

test('在同一個位置連續貼圖，保留貼上次序、每張的階段和最後游標', async ({ page }) => {
  await page.goto('/trades');
  await page.getByRole('main').getByRole('button', { name: 'Open journal', exact: true }).first().click();
  const editor = page.getByRole('textbox', { name: 'Trade notes' });
  await editor.fill('左右');
  await editor.evaluate(el => {
    window.getSelection()?.collapse(el.firstChild!, 1);
    for (const width of [111, 222, 333, 444]) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      const bytes = Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0));
      const files = new DataTransfer();
      files.items.add(new File([bytes], width + '.png', { type: 'image/png' }));
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: files, bubbles: true, cancelable: true }));
    }
  });
  const review = page.getByRole('dialog', { name: 'Chart review' });
  await expect(review.getByRole('navigation').getByRole('button').first()).toHaveAttribute('aria-current', 'true');
  await review.getByRole('button', { name: 'Back to notes' }).click();
  await page.keyboard.insertText('中');
  await expect.poll(() => editor.evaluate(el => Array.from(el.childNodes, node =>
    node instanceof HTMLImageElement ? node.naturalWidth : node.textContent).filter(Boolean)))
    .toEqual(['左', 111, 222, 333, 444, '中', '右']);
  expect(await editor.locator('img').evaluateAll(images =>
    images.map(img => JSON.parse(img.getAttribute('data-review')!).phase)))
    .toEqual(['before', 'entry', 'exit', 'after']);
});

test('窄版筆記的四張圖片保持同一列，雙指縮放後單指拖曳不誤觸還原', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/journal');
  const editor = page.getByRole('main').getByRole('textbox', { name: 'Daily notes' }).first();
  await expect(editor).toHaveAttribute('contenteditable', 'true');
  await attach(editor, 'drop', 4);
  const review = page.getByRole('dialog', { name: 'Chart review' });
  const img = review.locator('button > img').last();
  const box = (await img.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', xs: number[]) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((v, id) => ({ x: v, y, id })) });
  await touch('touchStart', [x - 24, x + 24]);
  await touch('touchMove', [x - 48, x + 48]);
  await touch('touchMove', [x - 72, x + 72]);
  await touch('touchEnd', []);
  await expect.poll(async () => (await img.boundingBox())!.width / box.width).toBeCloseTo(3);
  const zoomed = (await img.boundingBox())!;
  await touch('touchStart', [x]);
  await touch('touchMove', [x - 40]);
  await touch('touchEnd', []);
  await expect.poll(async () => (await img.boundingBox())!.x).toBeLessThan(zoomed.x - 35);
  await expect(review.getByRole('button', { name: 'Fit chart', exact: true })).toBeVisible();
  await review.getByRole('button', { name: 'Back to notes' }).click();
  const positions = await editor.locator('img').evaluateAll(images => images.map(i => i.getBoundingClientRect().y));
  expect(positions).toHaveLength(4);
  expect(Math.max(...positions) - Math.min(...positions)).toBeLessThanOrEqual(1);
});
