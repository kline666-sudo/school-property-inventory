import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDB, setDatabaseName } from '../src/database/db';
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
    await store.saveUnknown({ inventoryYearId: y1.id, scannedSuffix: '9999999', itemName: '不明物', newLocation: 'B', status: 'found', note: '' });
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

  it('後七碼搜尋（含前導零與多筆）', async () => {
    await seed();
    expect(await store.searchAssetsBySuffix('4567890')).toHaveLength(2);
    expect(await store.searchAssetsBySuffix('0001234')).toHaveLength(1);
    expect(await store.searchAssetsBySuffix('0000000')).toHaveLength(0);
  });
});

describe('不明財產', () => {
  it('成功登記、重複登記更新不新增、不影響原始統計', async () => {
    const { year, assets } = await seed();
    await store.saveUnknown({ inventoryYearId: year.id, scannedSuffix: '9999999', itemName: '舊椅子', newLocation: 'A', status: 'found', note: '' });
    await store.saveUnknown({ inventoryYearId: year.id, scannedSuffix: '9999999', itemName: '舊椅子（已確認）', newLocation: 'B', status: 'found', note: '備註' });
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
    await store.saveUnknown({ inventoryYearId: year.id, scannedSuffix: '9999999', itemName: '不明物', newLocation: 'B', status: 'found', note: '' });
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
      inventoryYearId: year.id, scannedSuffix: '9999999', itemName: '  ',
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

describe('後七碼變更相容性', () => {
  it('已匯入財產舊六碼 suffix：以七碼查得到且自動回寫，不需重新匯入', async () => {
    const db = await getDB();
    // Simulate an asset imported before the change: stored suffix is six digits.
    await db.put('assets', {
      id: 'legacy-1', assetNumber: '3140401-09-3001234', suffix: '001234',
      itemName: '舊匯入設備', useUntil: '', originalLocation: '教室',
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    });
    const found = await store.searchAssetsBySuffix('3001234');
    expect(found).toHaveLength(1);
    expect(found[0].itemName).toBe('舊匯入設備');
    expect(found[0].suffix).toBe('3001234');
    const stored = await db.get('assets', 'legacy-1');
    expect(stored.suffix).toBe('3001234'); // migrated in place
  });

  it('舊六碼不明財產：七碼查詢對應得到，儲存升級為七碼且不新增', async () => {
    const year = await store.createYear('115 學年度');
    const db = await getDB();
    await db.put('unknownAssets', {
      id: 'legacy-u1', inventoryYearId: year.id, scannedSuffix: '001234',
      itemName: '舊不明物', newLocation: 'A', status: 'found', note: '',
      inventoriedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    });
    const existing = await store.findUnknown(year.id, '3001234');
    expect(existing?.id).toBe('legacy-u1');
    await store.saveUnknown({
      inventoryYearId: year.id, scannedSuffix: '3001234', itemName: '舊不明物（已確認）',
      newLocation: 'B', status: 'found', note: '',
    });
    const unknown = await store.listUnknown(year.id);
    expect(unknown).toHaveLength(1);
    expect(unknown[0].id).toBe('legacy-u1');
    expect(unknown[0].scannedSuffix).toBe('3001234');
    expect(unknown[0].newLocation).toBe('B');
  });

  it('舊備份六碼不明財產可通過驗證還原', async () => {
    const { year } = await seed();
    const backup = await store.exportBackup();
    backup.unknownAssets = [{
      id: 'legacy-u2', inventoryYearId: year.id, scannedSuffix: '001234',
      itemName: '舊備份不明物', newLocation: 'A', status: 'found', note: '',
      inventoriedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    }];
    expect(() => store.validateBackup(backup)).not.toThrow();
    await store.restoreBackup(backup);
    expect(await store.listUnknown(year.id)).toHaveLength(1);
  });
});

import { openDB } from 'idb';

describe('財產異動資料層（第 1 步）', () => {
  it('T-01 從 v1 資料庫升級到 v2：既有四個 store 資料完整，新增空的 transfers', async () => {
    const name = `test-db-v1-upgrade-${counter}`;
    // Build a v1 database exactly as the previous release did, with data.
    const v1 = await openDB(name, 1, {
      upgrade(db) {
        const assets = db.createObjectStore('assets', { keyPath: 'id' });
        assets.createIndex('by-assetNumber', 'assetNumber', { unique: true });
        assets.createIndex('by-suffix', 'suffix');
        db.createObjectStore('inventoryYears', { keyPath: 'id' });
        const records = db.createObjectStore('inventoryRecords', { keyPath: 'id' });
        records.createIndex('by-year', 'inventoryYearId');
        records.createIndex('by-year-asset', ['inventoryYearId', 'assetId'], { unique: true });
        const unknown = db.createObjectStore('unknownAssets', { keyPath: 'id' });
        unknown.createIndex('by-year', 'inventoryYearId');
        unknown.createIndex('by-year-suffix', ['inventoryYearId', 'scannedSuffix'], { unique: true });
      },
    });
    await v1.put('assets', {
      id: 'a1', assetNumber: '001234567890', suffix: '4567890', itemName: '投影機',
      useUntil: '120/12/31', originalLocation: '資訊教室',
      createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
    });
    await v1.put('inventoryYears', { id: 'y1', yearName: '115 學年度', createdAt: '2026-01-01T00:00:00Z' });
    await v1.put('inventoryRecords', {
      id: 'r1', inventoryYearId: 'y1', assetId: 'a1', status: 'found', newLocation: 'A',
      inventoriedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    });
    await v1.put('unknownAssets', {
      id: 'u1', inventoryYearId: 'y1', scannedSuffix: '9999999', itemName: '不明物',
      newLocation: 'B', status: 'found', note: '',
      inventoriedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    });
    v1.close();

    setDatabaseName(name);
    const db = await getDB();
    expect(db.version).toBe(2);
    expect([...db.objectStoreNames].sort()).toEqual(
      ['assets', 'inventoryRecords', 'inventoryYears', 'transfers', 'unknownAssets'],
    );
    expect(await store.listAssets()).toHaveLength(1);
    expect((await store.listAssets())[0].assetNumber).toBe('001234567890');
    expect(await store.listYears()).toHaveLength(1);
    expect(await store.listRecords('y1')).toHaveLength(1);
    expect(await store.listUnknown('y1')).toHaveLength(1);
    expect(await store.listTransfers()).toEqual([]);
  });

  it('異動新增、依月份讀取、修改、刪除', async () => {
    const { assets } = await seed();
    const t = await store.createTransfer({
      type: 'move', assetNumber: assets[0].assetNumber, itemName: assets[0].itemName,
      assetId: assets[0].id, fromLocation: '資訊教室', toLocation: '電腦教室',
      fromCustodian: '甲', toCustodian: '乙', counterparty: '', note: '文號123',
      date: '2026-12-05',
    });
    expect(t.done).toBe(false);
    await store.createTransfer({
      type: 'out', assetNumber: assets[1].assetNumber, itemName: assets[1].itemName,
      assetId: assets[1].id, fromLocation: '辦公室', toLocation: '',
      fromCustodian: '甲', toCustodian: '', counterparty: '他校', note: '',
      date: '2027-01-10', done: true,
    });
    expect(await store.listTransfers()).toHaveLength(2);
    expect((await store.listTransfersByMonth('2026-12')).map((x) => x.id)).toEqual([t.id]);
    expect(await store.listTransfersByMonth('2026-11')).toEqual([]);

    const updated = await store.updateTransfer(t.id, { done: true, toLocation: '圖書館' });
    expect(updated.done).toBe(true);
    expect(updated.toLocation).toBe('圖書館');
    expect(updated.createdAt).toBe(t.createdAt);
    expect((await store.getTransfer(t.id))?.done).toBe(true);
    await expect(store.updateTransfer('no-such-id', { done: true })).rejects.toThrow('找不到');

    await store.deleteTransfer(t.id);
    expect(await store.listTransfers()).toHaveLength(1);
    expect(await store.getTransfer(t.id)).toBeUndefined();
  });

  it('異動輸入驗證：編號太短、缺名稱、日期格式錯誤拒絕', async () => {
    const { assets } = await seed();
    const base = {
      type: 'move' as const, assetNumber: assets[0].assetNumber, itemName: '投影機',
      assetId: assets[0].id, fromLocation: '', toLocation: '', fromCustodian: '',
      toCustodian: '', counterparty: '', note: '', date: '2026-12-05',
    };
    await expect(store.createTransfer({ ...base, assetNumber: '123' })).rejects.toThrow('七碼');
    await expect(store.createTransfer({ ...base, itemName: '  ' })).rejects.toThrow('財產名稱');
    await expect(store.createTransfer({ ...base, date: '2026/12/05' })).rejects.toThrow('日期');
    expect(await store.listTransfers()).toEqual([]);
  });
});

import { effectiveAssets as effectiveAssetsForTest } from '../src/services/core';

describe('財產異動頁面流程（第 2 步）', () => {
  it('T-02 登錄 move：帶出編號名稱原位置，儲存後 assets 不變', async () => {
    const { assets } = await seed();
    const before = await store.listAssets();
    const t = await store.createExistingAssetTransfer({
      type: 'move', assetId: assets[0].id, toLocation: '電腦教室',
      fromCustodian: '甲老師', toCustodian: '乙老師', counterparty: '',
      note: '', classroomCode: '68 一甲', category: '電腦主機（Acer）', block: '北棟C棟', date: '2026-12-21',
    });
    expect(t.assetNumber).toBe(assets[0].assetNumber);
    expect(t.itemName).toBe(assets[0].itemName);
    expect(t.fromLocation).toBe(assets[0].originalLocation);
    expect(t.toLocation).toBe('電腦教室');
    expect(t.classroomCode).toBe('68 一甲');
    expect(t.category).toBe('電腦主機（Acer）');
    expect(t.block).toBe('北棟C棟');
    expect(t.done).toBe(false);
    expect(await store.listAssets()).toEqual(before);
  });

  it('T-03 登錄 out：自尚未盤點與統計消失，恆等式成立', async () => {
    const { year, assets } = await seed();
    await store.saveRecord({ inventoryYearId: year.id, assetId: assets[0].id, status: 'found', newLocation: 'A' });
    await store.createExistingAssetTransfer({
      type: 'out', assetId: assets[0].id, toLocation: '', fromCustodian: '甲老師',
      toCustodian: '', counterparty: '他校', note: '文號1', date: '2026-12-21',
    });
    const transfers = await store.listTransfers();
    const lists = buildYearLists(
      effectiveAssetsForTest(await store.listAssets(), transfers),
      (await store.listRecords(year.id)).filter((r) => r.assetId !== assets[0].id),
      [],
    );
    expect(lists.stats.total).toBe(2);
    expect(lists.notInventoried.map((a) => a.id)).not.toContain(assets[0].id);
    expect(lists.stats.found + lists.stats.missing + lists.stats.notInventoried).toBe(lists.stats.total);
  });

  it('T-04 刪除 out 異動：財產恢復，統計回到原狀', async () => {
    const { year, assets } = await seed();
    const t = await store.createExistingAssetTransfer({
      type: 'out', assetId: assets[0].id, toLocation: '', fromCustodian: '',
      toCustodian: '', counterparty: '他校', note: '', date: '2026-12-21',
    });
    expect(effectiveAssetsForTest(await store.listAssets(), await store.listTransfers())).toHaveLength(2);
    await store.deleteTransfer(t.id);
    const lists = buildYearLists(
      effectiveAssetsForTest(await store.listAssets(), await store.listTransfers()),
      await store.listRecords(year.id), [],
    );
    expect(lists.stats.total).toBe(3);
    expect(lists.stats.notInventoried).toBe(3);
  });

  it('T-05 登錄 new 編號與既有重複：阻擋且不寫入', async () => {
    const { assets } = await seed();
    await expect(store.createIncomingTransfer({
      type: 'new', assetNumber: assets[0].assetNumber, itemName: '新投影機',
      useUntil: '121/12/31', toLocation: '資訊教室', toCustodian: '甲老師',
      counterparty: '', note: '', date: '2026-12-21',
    })).rejects.toThrow('已存在');
    expect(await store.listAssets()).toHaveLength(3);
    expect(await store.listTransfers()).toEqual([]);
    await expect(store.createIncomingTransfer({
      type: 'new', assetNumber: '123', itemName: '短編號', useUntil: '',
      toLocation: '', toCustodian: '', counterparty: '', note: '', date: '2026-12-21',
    })).rejects.toThrow('七碼');
    expect(await store.listAssets()).toHaveLength(3);
  });

  it('T-06 登錄 in 後盤點該編號：查得到、不進不明財產、出現在尚未盤點', async () => {
    const { year } = await seed();
    const { asset } = await store.createIncomingTransfer({
      type: 'in', assetNumber: '555000009999', itemName: '轉入平板',
      useUntil: '120/06/30', toLocation: '圖書館', toCustodian: '丙老師',
      counterparty: '他校', note: '', classroomCode: '205', date: '2026-12-21',
    });
    const found = await store.searchAssetsBySuffix('0009999');
    expect(found.map((a) => a.id)).toEqual([asset.id]);
    const lists = buildYearLists(
      effectiveAssetsForTest(await store.listAssets(), await store.listTransfers()),
      await store.listRecords(year.id), await store.listUnknown(year.id),
    );
    expect(lists.notInventoried.map((a) => a.id)).toContain(asset.id);
    expect(lists.stats.unknown).toBe(0);
    await store.saveRecord({ inventoryYearId: year.id, assetId: asset.id, status: 'found', newLocation: 'F' });
    expect(await store.listRecords(year.id)).toHaveLength(1);
  });

  it('T-07 刪除已盤點的 new：拒絕並說明；未盤點的 new 連同 assets 刪除', async () => {
    const { year } = await seed();
    const first = await store.createIncomingTransfer({
      type: 'new', assetNumber: '555000008888', itemName: '新購螢幕',
      useUntil: '121/12/31', toLocation: '辦公室', toCustodian: '甲老師',
      counterparty: '', note: '', date: '2026-12-21',
    });
    await store.saveRecord({ inventoryYearId: year.id, assetId: first.asset.id, status: 'found', newLocation: 'E' });
    await expect(store.deleteTransfer(first.transfer.id)).rejects.toThrow('已有盤點紀錄');
    expect(await store.listAssets()).toHaveLength(4);
    expect(await store.listTransfers()).toHaveLength(1);

    const second = await store.createIncomingTransfer({
      type: 'new', assetNumber: '555000007777', itemName: '新購鍵盤',
      useUntil: '121/12/31', toLocation: '辦公室', toCustodian: '甲老師',
      counterparty: '', note: '', date: '2026-12-21',
    });
    await store.deleteTransfer(second.transfer.id);
    expect((await store.listAssets()).map((a) => a.assetNumber)).not.toContain('555000007777');
    expect(await store.listTransfers()).toHaveLength(1);
  });

  it('報廢異動：變更後位置與保管人自動填「報廢」', async () => {
    const { assets } = await seed();
    const t = await store.createExistingAssetTransfer({
      type: 'scrap', assetId: assets[1].id, toLocation: '隨便填',
      fromCustodian: '甲老師', toCustodian: '隨便填', counterparty: '',
      note: '', date: '2026-12-21',
    });
    expect(t.toLocation).toBe('報廢');
    expect(t.toCustodian).toBe('報廢');
    expect(effectiveAssetsForTest(await store.listAssets(), [t])).toHaveLength(2);
  });
});
