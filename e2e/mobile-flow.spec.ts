import { expect, test } from '@playwright/test';

// 手機 viewport（iPhone 尺寸）主流程：底部導覽、盤點大按鈕、無橫向破版
test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 3,
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
});

test('手機主流程：底部導覽 → 建立年度 → 匯入 → 盤點儲存 → 成果', async ({ page }) => {
  await page.goto(process.env.E2E_BASE_URL ?? '/');
  await expect(page.getByRole('heading', { name: '學校財產年度盤點管理系統' })).toBeVisible();

  // 底部導覽列可見，桌面選單隱藏
  const bottomNav = page.getByRole('navigation', { name: '手機導覽' });
  await expect(bottomNav).toBeVisible();
  await expect(page.getByRole('navigation', { name: '主選單' })).toBeHidden();

  // 建立年度
  await bottomNav.getByRole('button', { name: /年度/ }).tap();
  await page.getByPlaceholder('例如 115 學年度').fill('115 學年度');
  await page.getByRole('button', { name: '建立新年度' }).tap();
  await expect(page.getByText('已建立年度「115 學年度」')).toBeVisible();

  // 匯入 CSV（虛構假資料）
  await bottomNav.getByRole('button', { name: /資料/ }).tap();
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
  await page.getByRole('button', { name: /確認匯入 2 筆/ }).tap();
  await expect(page.getByText(/匯入完成：新增 2 筆/)).toBeVisible();

  // 盤點：輸入後七碼（滿 7 碼自動查詢）→ 點 A 區大按鈕 → 儲存
  await bottomNav.getByRole('button', { name: /盤點/ }).tap();
  const suffixInput = page.getByLabel('請輸入財產編號後七碼');
  await expect(suffixInput).toHaveAttribute('inputmode', 'numeric');
  await suffixInput.fill('4567890');
  await expect(page.getByText('001234567890').filter({ visible: true })).toBeVisible();
  await expect(page.getByText('投影機', { exact: true })).toBeVisible();
  await page.getByRole('radiogroup', { name: '目前實際存放位置' }).getByRole('radio', { name: 'A' }).tap();
  await page.getByRole('button', { name: '儲存本次盤點' }).tap();
  await expect(page.getByText(/已儲存盤點/)).toBeVisible();
  // 儲存後輸入欄清空，方便連續輸入下一筆
  await expect(suffixInput).toHaveValue('');

  // 成果頁統計
  await bottomNav.getByRole('button', { name: /成果/ }).tap();
  await expect(page.getByText('50.0%')).toBeVisible();

  // 更多選單 → 尚未盤點（手機卡片式清單）
  await bottomNav.getByRole('button', { name: /更多/ }).tap();
  await page.getByRole('button', { name: '尚未盤點' }).tap();
  await expect(page.getByText('111000001234').filter({ visible: true })).toBeVisible();

  // 無橫向破版
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
