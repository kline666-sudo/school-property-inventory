import { expect, test } from '@playwright/test';

test('主流程：建立年度 → 匯入清冊 → 盤點 → 不明財產 → 後台統計', async ({ page }) => {
  await page.goto(process.env.E2E_BASE_URL ?? '/');
  await expect(page.getByRole('heading', { name: '學校財產年度盤點管理系統' })).toBeVisible();

  // 建立年度
  await page.locator('nav').getByRole('button', { name: '年度設定' }).click();
  await page.getByPlaceholder('例如 115 學年度').fill('115 學年度');
  await page.getByRole('button', { name: '建立新年度' }).click();
  await expect(page.getByText('已建立年度「115 學年度」')).toBeVisible();

  // 匯入 CSV 清冊（虛構假資料）
  await page.locator('nav').getByRole('button', { name: '資料管理' }).click();
  const csv = [
    '財產編號,內容物名稱,使用期限,原存放位置',
    '001234567890,投影機,120/12/31,資訊教室',
    '111000001234,平板電腦,118/12/31,圖書館',
  ].join('\n');
  await page.locator('input[type="file"][accept=".xlsx,.xls,.csv"]').setInputFiles({
    name: 'assets.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf-8'),
  });
  await expect(page.getByText('欄位對應確認')).toBeVisible();
  await expect(page.getByText('001234567890').filter({ visible: true })).toBeVisible();
  await page.getByRole('button', { name: /確認匯入 2 筆/ }).click();
  await expect(page.getByText(/匯入完成：新增 2 筆/)).toBeVisible();

  // 盤點：輸入後七碼查詢並儲存
  await page.getByRole('button', { name: '財產盤點', exact: true }).click();
  await page.getByLabel('請輸入財產編號後七碼').fill('4567890');
  await page.getByRole('button', { name: '查詢' }).click();
  await expect(page.getByText('001234567890').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('投影機', { exact: true })).toBeVisible();
  await page.getByRole('radiogroup', { name: '目前實際存放位置' }).getByRole('radio', { name: 'A' }).click();
  await expect(page.getByRole('radiogroup', { name: '財產是否存在' }).getByRole('radio', { name: /存在/ }).filter({ visible: true })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: '儲存本次盤點' }).click();
  await expect(page.getByText(/已儲存盤點/)).toBeVisible();

  // 不明財產
  await page.getByLabel('請輸入財產編號後七碼').fill('9999999');
  await page.getByRole('button', { name: '查詢' }).click();
  await expect(
    page.getByText('此財產編號不在目前個人保管清冊內，已列入不明財產登記。'),
  ).toBeVisible();
  await page.getByLabel('內容物名稱（手動填寫）').fill('舊椅子');
  await page.getByRole('radiogroup', { name: '目前存放位置' }).getByRole('radio', { name: 'B' }).click();
  await page.getByRole('button', { name: '儲存不明財產登記' }).click();
  await expect(page.getByText(/已登記不明財產/)).toBeVisible();

  // 後台統計：總數 2、已找到 1、尚未盤點 1、完成率 50%
  await page.locator('nav').getByRole('button', { name: '盤點成果' }).click();
  await expect(page.getByText('盤點完成率')).toBeVisible();
  await expect(page.getByText('50.0%')).toBeVisible();
  await expect(page.getByRole('button', { name: /A 區清冊（1）/ })).toBeVisible();
  await expect(page.getByText('001234567890').filter({ visible: true })).toBeVisible();

  // 尚未盤點頁
  await page.locator('nav').getByRole('button', { name: '尚未盤點' }).click();
  await expect(page.getByText('111000001234').filter({ visible: true })).toBeVisible();
});
