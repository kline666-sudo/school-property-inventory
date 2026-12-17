import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { setDatabaseName } from '../src/database/db';
import * as store from '../src/services/store';
import { buildYearLists } from '../src/services/core';

let counter = 0;
beforeEach(() => {
  counter += 1;
  setDatabaseName(`test-db-${counter}`);
});

const sampleRows = [
  { assetNumber: '001234567890', itemName: '投影機', useUntil: '120/12/31', originalLocation: '資訊教室' },
  { assetNumber: '999234567890', itemName: '筆記型電腦', useUntil: '119/06/30', originalLocation: '辦公室' },
  { assetNumber: '111000001234', itemName: '平板電腦', useUntil: '118/12/31', originalLocation: '圖書館' },
];

async function seed() {
  const year = await store.createYear('115 學年度');
  await store.importAssets(sampleRows);
  const assets = await store.listAssets();
  return { year, assets };
}

describe('年度管理', () => {
  it('建立新年度、重複名稱拒絕、空名稱拒絕', async () => {
    const y = await store.createYear('115 學年度');
    expect(y.yearName).toBe('115 學年度');
    await expect(store.createYear('115 學年度')).rejects.toThrow('已存在');
    await expect(store.createYear('  ')).rejects.toThrow();
    expect(await store.listYears()).toHaveLength(1);
  });

  it('切換年度資料互不影響、歷年資料保留', async () => {
    const { year: y1, assets } = await seed();
    const y2 = await store.createYear('116 學年度');
    await store.saveRecord({ inventoryYearId: y1.id, assetId: assets[0].id, status: 'found', newLocation: 'A' });
    expect(await store.listRecords(y1.id)).toHaveLength(1);
    expect(await store.listRecords(y2.id)).toHaveLength(0);
    await store.saveRecord({ inventoryYearId: y2.id, assetId: assets[0].id, status: 'missing', newLocation: null });
    const r1 = await store.listRecords(y1.id);
    expect(r1[0].status).toBe('found');
  });

  it('重置單一年度：其他年度與原始清冊不受影響', async () => {
    const { year: y1, assets } = await seed();
    const y2 = await store.createYear('116 學年度');
    await store.saveRecord({ inventoryYearId: y1.id, assetId: assets[0].id, status: 'found', newLocation: 'A' });
    await store.saveUnknown({ inventoryYearId: y1.id, scannedSuffix: '999999', itemName: '不明物', newLocation: 'B', status: 'found', note: '' });
    await store.saveRecord({ inventoryYearId: y2.id, assetId: assets[1].id, status: 'found', newLocation: 'C' });
    const result = await store.resetYear(y1.id);
    expect(result).toEqual({ records: 1, unknown: 1 });
    expect(await store.listRecords(y1.id)).toHaveLength(0);
    expect(await store.listUnknown(y1.id)).toHaveLength(0);
    expect(await store.listRecords(y2.id)).toHaveLength(1);
    expect(await store.listAssets()).toHaveLength(3);
    expect(await store.listYears()).toHaveLength(2);
  });
});

describe('盤點儲存', () => {
  it('勾選存在並選位置可儲存；原存放位置不被覆蓋', async () => {
    const { year, assets } = await seed();
    const rec = await store.saveRecord({ inventoryYearId: year.id, assetId: assets[0].id, status: 'found', newLocation: 'D' });
    expect(rec.newLocation).toBe('D');
    const after = await store.listAssets();
    expect(after.find((a) => a.id === assets[0].id)?.originalLocation).toBe(assets[0].originalLocation);
  });

  it('未選擇位置時不可儲存存在紀錄', async () => {
    const { year, assets } = await seed();
    await expect(
      store.saveRecord({ inventoryYearId: year.id, assetId: assets[0].id, status: 'found', newLocation: null }),
    ).rejects.toThrow('必須選擇');
    expect(await store.listRecords(year.id)).toHaveLength(0);
  });

  it('未勾選存在記錄為 missing 且不需位置', async () => {
    const { year, assets } = await seed();
    const rec = await store.saveRecord({ inventoryYearId: year.id, assetId: assets[0].id, status: 'missing', newLocation: 'A' });
    expect(rec.status).toBe('missing');
    expect(rec.newLocation).toBeNull();
  });

  it('重複盤點同一財產更新原紀錄、不重複計數', async () => {
    const { year, assets } = await seed();
    await store.saveRecord({ inventoryYearId: year.id, assetId: assets[0].id, status: 'found', newLocation: 'A' });
    await store.saveRecord({ inventoryYearId: year.id, assetId: assets[0].id, status: 'found', newLocation: 'F' });
    const records = await store.listRecords(year.id);
    expect(records).toHaveLength(1);
    expect(records[0].newLocation).toBe('F');
    const lists = buildYearLists(assets, records, []);
    expect(lists.stats.found).toBe(1);
    expect(lists.byLocation.F).toHaveLength(1);
    expect(lists.byLocation.A).toHaveLength(0);
  });

  it('後六碼搜尋（含前導零與多筆）', async () => {
    await seed();
    expect(await store.searchAssetsBySuffix('567890')).toHaveLength(2);
    expect(await store.searchAssetsBySuffix('001234')).toHaveLength(1);
    expect(await store.searchAssetsBySuffix('000000')).toHaveLength(0);
  });
});

describe('不明財產', () => {
  it('成功登記、重複登記更新不新增、不影響原始統計', async () => {
    const { year, assets } = await seed();
    await store.saveUnknown({ inventoryYearId: year.id, scannedSuffix: '999999', itemName: '舊椅子', newLocation: 'A', status: 'found', note: '' });
    await store.saveUnknown({ inventoryYearId: year.id, scannedSuffix: '999999', itemName: '舊椅子（已確認）', newLocation: 'B', status: 'found', note: '備註' });
    const unknown = await store.listUnknown(year.id);
    expect(unknown).toHaveLength(1);
    expect(unknown[0].itemName).toBe('舊椅子（已確認）');
    expect(unknown[0].newLocation).toBe('B');
    const lists = buildYearLists(assets, [], unknown);
    expect(lists.stats.total).toBe(3);
    expect(lists.stats.completionRate).toBe(0);
    expect(lists.stats.unknown).toBe(1);
    expect(await store.listAssets()).toHaveLength(3);
  });
});

describe('備份與還原', () => {
  it('備份包含全部資料，還原後一致', async () => {
    const { year, assets } = await seed();
    await store.saveRecord({ inventoryYearId: year.id, assetId: assets[0].id, status: 'found', newLocation: 'A' });
    await store.saveUnknown({ inventoryYearId: year.id, scannedSuffix: '999999', itemName: '不明物', newLocation: 'B', status: 'found', note: '' });
    const backup = await store.exportBackup();
    expect(backup.version).toBe(1);
    expect(backup.assets).toHaveLength(3);
    expect(backup.inventoryYears).toHaveLength(1);
    expect(backup.inventoryRecords).toHaveLength(1);
    expect(backup.unknownAssets).toHaveLength(1);

    // Wipe by resetting + importing extra, then restore
    await store.resetYear(year.id);
    await store.restoreBackup(backup);
    expect(await store.listRecords(year.id)).toHaveLength(1);
    expect(await store.listUnknown(year.id)).toHaveLength(1);
    expect((await store.listAssets())[0].assetNumber).toMatch(/^0|^9|^1/);
  });

  it('格式錯誤的備份被拒絕且不破壞現有資料', async () => {
    await seed();
    expect(() => store.validateBackup({ hello: 'world' })).toThrow();
    expect(() => store.validateBackup(null)).toThrow();
    await expect(store.restoreBackup({ app: 'other' } as never)).rejects.toThrow();
    expect(await store.listAssets()).toHaveLength(3);
  });
});

describe('審查修正', () => {
  it('不明財產品名必填', async () => {
    const { year } = await seed();
    await expect(store.saveUnknown({
      inventoryYearId: year.id, scannedSuffix: '999999', itemName: '  ',
      newLocation: 'A', status: 'found', note: '',
    })).rejects.toThrow('內容物名稱');
  });

  it('備份版本不符或紀錄參照錯誤時拒絕還原', async () => {
    const { year, assets } = await seed();
    await store.saveRecord({ inventoryYearId: year.id, assetId: assets[0].id, status: 'found', newLocation: 'A' });
    const backup = await store.exportBackup();
    expect(() => store.validateBackup({ ...backup, version: 999 })).toThrow('版本不支援');
    const badLoc = structuredClone(backup);
    (badLoc.inventoryRecords[0] as { newLocation: string }).newLocation = 'G';
    expect(() => store.validateBackup(badLoc)).toThrow();
    const orphan = structuredClone(backup);
    orphan.inventoryRecords[0].assetId = 'no-such-asset';
    expect(() => store.validateBackup(orphan)).toThrow();
    expect(await store.listAssets()).toHaveLength(3);
  });
});
