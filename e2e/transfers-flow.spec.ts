import { expect, test } from '@playwright/test';

test('財產異動：登錄 move、勾選完成、登錄 new、刪除異動', async ({ page }) => {
  await page.goto(process.env.E2E_BASE_URL ?? '/');
  await expect(page.getByRole('heading', { name: '學校財產年度盤點管理系統' })).toBeVisible();

  // 建立年度並匯入清冊（虛構假資料）
  await page.locator('nav').getByRole('button', { name: '年度設定' }).click();
  await page.getByPlaceholder('例如 115 學年度').fill('115 學年度');
  await page.getByRole('button', { name: '建立新年度' }).click();
  await expect(page.getByText('已建立年度「115 學年度」')).toBeVisible();
  await page.locator('nav').getByRole('button', { name: '資料管理' }).click();
  const csv = [
    '財產編號,內容物名稱,使用期限,原存放位置',
    '001234567890,投影機,120/12/31,"一甲教室（備註：依據測試函辦理）"',
  ].join('\n');
  await page.locator('input[type="file"][accept=".xlsx,.xls,.csv"]').setInputFiles({
    name: 'assets.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf-8'),
  });
  await page.getByRole('button', { name: /確認匯入 1 筆/ }).click();
  await expect(page.getByText(/匯入完成：新增 1 筆/)).toBeVisible();

  // 財產異動頁：move 後七碼查詢帶出資料
  await page.locator('nav').getByRole('button', { name: '財產異動' }).click();
  await expect(page.getByRole('heading', { name: '財產異動', exact: true })).toBeVisible();
  await page.getByLabel('財產編號後七碼').fill('4567890');
  await expect(page.getByText('001234567890').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('投影機', { exact: true })).toBeVisible();
  const locationOptions = await page.locator('#location-suggestions option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
  expect(locationOptions).toContain('70 一丙');
  expect(locationOptions.some((v) => v.includes('備註'))).toBe(false);
  await page.getByLabel('變更後位置').fill('70 一丙');
  await page.getByLabel('保管人', { exact: true }).fill('乙老師');
  await expect(page.getByLabel('教室編號')).toHaveValue('70 一丙');
  await page.getByRole('button', { name: '儲存異動' }).click();
  await expect(page.getByText(/已儲存財產異動/)).toBeVisible();
  await expect(page.getByText(/教室編號：70 一丙/)).toBeVisible();

  // 勾選是否完成
  await page.getByLabel('是否完成 001234567890').check();
  await expect(page.getByText('已標記完成。')).toBeVisible();

  // 登錄 new
  await page.getByLabel('異動類型').selectOption('new');
  await page.getByLabel('完整財產編號').fill('555000007777');
  await page.getByLabel('財產名稱').fill('新購鍵盤');
  await page.getByLabel('變更後位置').fill('辦公室');
  await page.getByRole('button', { name: '儲存異動' }).click();
  await expect(page.getByText(/555000007777｜新購鍵盤/)).toBeVisible();

  // 刪除 new 異動（確認對話框自動接受）
  page.on('dialog', (d) => void d.accept());
  const row = page.locator('li', { hasText: '555000007777' });
  await row.getByRole('button', { name: '刪除' }).click();
  await expect(page.getByText('已刪除財產異動。')).toBeVisible();
  await expect(page.getByText(/555000007777｜新購鍵盤/)).toHaveCount(0);
});
