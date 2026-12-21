import { getDB, newId, nowISO } from '../database/db';
import type {
  Asset,
  BackupData,
  ImportRow,
  InventoryRecord,
  InventoryYear,
  LocationCode,
  RecordStatus,
  Transfer,
  TransferType,
  UnknownAsset,
} from '../types';
import { suffixOf } from './core';

export const BACKUP_VERSION = 1;

// ---------- Years ----------
export async function listYears(): Promise<InventoryYear[]> {
  const db = await getDB();
  const years = (await db.getAll('inventoryYears')) as InventoryYear[];
  return years.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function createYear(yearName: string): Promise<InventoryYear> {
  const name = yearName.trim();
  if (!name) throw new Error('請輸入年度名稱。');
  const years = await listYears();
  if (years.some((y) => y.yearName === name)) throw new Error(`年度「${name}」已存在。`);
  const year: InventoryYear = { id: newId(), yearName: name, createdAt: nowISO() };
  const db = await getDB();
  await db.put('inventoryYears', year);
  return year;
}

/** Delete only this year's records + unknown assets. Assets and other years are untouched. */
export async function resetYear(yearId: string): Promise<{ records: number; unknown: number }> {
  const db = await getDB();
  const tx = db.transaction(['inventoryRecords', 'unknownAssets'], 'readwrite');
  const recKeys = await tx.objectStore('inventoryRecords').index('by-year').getAllKeys(yearId);
  const unkKeys = await tx.objectStore('unknownAssets').index('by-year').getAllKeys(yearId);
  for (const k of recKeys) await tx.objectStore('inventoryRecords').delete(k);
  for (const k of unkKeys) await tx.objectStore('unknownAssets').delete(k);
  await tx.done;
  return { records: recKeys.length, unknown: unkKeys.length };
}

export async function countYearRecords(yearId: string): Promise<{ records: number; unknown: number }> {
  const db = await getDB();
  const records = await db.countFromIndex('inventoryRecords', 'by-year', yearId);
  const unknown = await db.countFromIndex('unknownAssets', 'by-year', yearId);
  return { records, unknown };
}

// ---------- Assets ----------
/**
 * Assets imported before the seven-digit change store a six-digit suffix.
 * Recompute suffix from the full asset number, return corrected copies, and
 * write stale values back so existing imports keep working with no re-import
 * and no data clearing. Only the derived suffix field is touched.
 */
async function normalizeAssetSuffixes(assets: Asset[]): Promise<Asset[]> {
  const stale = assets.filter((a) => a.suffix !== suffixOf(a.assetNumber));
  if (stale.length === 0) return assets;
  const corrected = assets.map((a) => ({ ...a, suffix: suffixOf(a.assetNumber) }));
  const db = await getDB();
  const tx = db.transaction('assets', 'readwrite');
  for (const a of corrected) {
    if (stale.some((s) => s.id === a.id)) await tx.store.put(a);
  }
  await tx.done;
  return corrected;
}

export async function listAssets(): Promise<Asset[]> {
  const db = await getDB();
  const assets = await normalizeAssetSuffixes((await db.getAll('assets')) as Asset[]);
  return assets.sort((a, b) => a.assetNumber.localeCompare(b.assetNumber));
}

export async function importAssets(rows: ImportRow[]): Promise<number> {
  const db = await getDB();
  const tx = db.transaction('assets', 'readwrite');
  const now = nowISO();
  for (const row of rows) {
    const asset: Asset = {
      id: newId(),
      assetNumber: row.assetNumber,
      suffix: suffixOf(row.assetNumber),
      itemName: row.itemName,
      useUntil: row.useUntil,
      originalLocation: row.originalLocation,
      createdAt: now,
      updatedAt: now,
    };
    await tx.store.put(asset);
  }
  await tx.done;
  return rows.length;
}

export async function searchAssetsBySuffix(suffix: string): Promise<Asset[]> {
  // Match on the suffix computed from the full number (not only the stored
  // index value) so pre-change six-digit suffixes are found by seven digits.
  const assets = await listAssets();
  return assets.filter((a) => suffixOf(a.assetNumber) === suffix);
}

// ---------- Inventory records ----------
export async function listRecords(yearId: string): Promise<InventoryRecord[]> {
  const db = await getDB();
  return (await db.getAllFromIndex('inventoryRecords', 'by-year', yearId)) as InventoryRecord[];
}

export async function saveRecord(input: {
  inventoryYearId: string;
  assetId: string;
  status: RecordStatus;
  newLocation: LocationCode | null;
}): Promise<InventoryRecord> {
  if (input.status === 'found' && !input.newLocation) {
    throw new Error('財產存在時，必須選擇目前實際存放位置（A～F）。');
  }
  const db = await getDB();
  const existing = (await db.getFromIndex('inventoryRecords', 'by-year-asset', [
    input.inventoryYearId,
    input.assetId,
  ])) as InventoryRecord | undefined;
  const now = nowISO();
  const record: InventoryRecord = {
    id: existing?.id ?? newId(),
    inventoryYearId: input.inventoryYearId,
    assetId: input.assetId,
    status: input.status,
    newLocation: input.status === 'found' ? input.newLocation : null,
    inventoriedAt: now,
    updatedAt: now,
  };
  await db.put('inventoryRecords', record);
  return record;
}

// ---------- Unknown assets ----------
export async function listUnknown(yearId: string): Promise<UnknownAsset[]> {
  const db = await getDB();
  const list = (await db.getAllFromIndex('unknownAssets', 'by-year', yearId)) as UnknownAsset[];
  return list.sort((a, b) => a.scannedSuffix.localeCompare(b.scannedSuffix));
}

export async function findUnknown(yearId: string, suffix: string): Promise<UnknownAsset | undefined> {
  const db = await getDB();
  const exact = (await db.getFromIndex('unknownAssets', 'by-year-suffix', [yearId, suffix])) as
    | UnknownAsset
    | undefined;
  if (exact) return exact;
  // Legacy compatibility: unknown assets registered before the change hold a
  // six-digit scannedSuffix. Match it by the last six digits of the new
  // seven-digit input; saving then upgrades that record to seven digits
  // (same id, see saveUnknown) instead of creating a duplicate.
  if (/^\d{7}$/.test(suffix)) {
    return (await db.getFromIndex('unknownAssets', 'by-year-suffix', [
      yearId,
      suffix.slice(-6),
    ])) as UnknownAsset | undefined;
  }
  return undefined;
}

export async function saveUnknown(input: {
  inventoryYearId: string;
  scannedSuffix: string;
  itemName: string;
  newLocation: LocationCode | null;
  status: RecordStatus;
  note: string;
}): Promise<UnknownAsset> {
  if (input.status === 'found' && !input.newLocation) {
    throw new Error('財產存在時，必須選擇目前實際存放位置（A～F）。');
  }
  if (!input.itemName.trim()) throw new Error('請填寫不明財產的內容物名稱。');
  const existing = await findUnknown(input.inventoryYearId, input.scannedSuffix);
  const now = nowISO();
  const item: UnknownAsset = {
    id: existing?.id ?? newId(),
    inventoryYearId: input.inventoryYearId,
    scannedSuffix: input.scannedSuffix,
    itemName: input.itemName.trim(),
    newLocation: input.status === 'found' ? input.newLocation : null,
    status: input.status,
    note: input.note.trim(),
    inventoriedAt: now,
    updatedAt: now,
  };
  const db = await getDB();
  await db.put('unknownAssets', item);
  return item;
}

export async function deleteUnknown(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('unknownAssets', id);
}

// ---------- Transfers（財產異動） ----------
export interface TransferInput {
  type: TransferType;
  assetNumber: string;
  itemName: string;
  assetId: string;
  fromLocation: string;
  toLocation: string;
  fromCustodian: string;
  toCustodian: string;
  counterparty: string;
  note: string;
  classroomCode?: string;
  category?: string;
  block?: string;
  date: string;
  done?: boolean;
}

function validateTransferInput(input: TransferInput): void {
  if (!['move', 'out', 'scrap', 'in', 'new'].includes(input.type)) {
    throw new Error('異動類型不正確。');
  }
  if (!input.assetNumber.trim() || input.assetNumber.trim().length < 7) {
    throw new Error('財產編號至少需七碼。');
  }
  if (!input.itemName.trim()) throw new Error('請填寫財產名稱。');
  if (!input.assetId) throw new Error('異動必須對應一筆財產。');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    throw new Error('異動日期格式不正確（需 YYYY-MM-DD）。');
  }
}

const sortTransfers = (list: Transfer[]): Transfer[] =>
  list.sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

export async function listTransfers(): Promise<Transfer[]> {
  const db = await getDB();
  return sortTransfers((await db.getAll('transfers')) as Transfer[]);
}

/** Transfers in one month (monthKey = YYYY-MM), via the by-date index. */
export async function listTransfersByMonth(monthKey: string): Promise<Transfer[]> {
  const db = await getDB();
  const range = IDBKeyRange.bound(`${monthKey}-01`, `${monthKey}-31`);
  const list = (await db.getAllFromIndex('transfers', 'by-date', range)) as Transfer[];
  return sortTransfers(list);
}

export async function getTransfer(id: string): Promise<Transfer | undefined> {
  const db = await getDB();
  return (await db.get('transfers', id)) as Transfer | undefined;
}

export async function createTransfer(input: TransferInput): Promise<Transfer> {
  validateTransferInput(input);
  const now = nowISO();
  const transfer: Transfer = {
    id: newId(),
    type: input.type,
    assetNumber: input.assetNumber.trim(),
    itemName: input.itemName.trim(),
    assetId: input.assetId,
    fromLocation: input.fromLocation.trim(),
    toLocation: input.toLocation.trim(),
    fromCustodian: input.fromCustodian.trim(),
    toCustodian: input.toCustodian.trim(),
    counterparty: input.counterparty.trim(),
    note: input.note.trim(),
    classroomCode: (input.classroomCode ?? '').trim(),
    category: (input.category ?? '').trim(),
    block: (input.block ?? '').trim(),
    date: input.date,
    done: input.done ?? false,
    createdAt: now,
    updatedAt: now,
  };
  const db = await getDB();
  await db.put('transfers', transfer);
  return transfer;
}

export async function updateTransfer(
  id: string,
  patch: Partial<TransferInput>,
): Promise<Transfer> {
  const existing = await getTransfer(id);
  if (!existing) throw new Error('找不到這筆財產異動。');
  const merged: TransferInput = { ...existing, ...patch };
  validateTransferInput(merged);
  const updated: Transfer = {
    ...existing,
    ...merged,
    assetNumber: merged.assetNumber.trim(),
    itemName: merged.itemName.trim(),
    fromLocation: merged.fromLocation.trim(),
    toLocation: merged.toLocation.trim(),
    fromCustodian: merged.fromCustodian.trim(),
    toCustodian: merged.toCustodian.trim(),
    counterparty: merged.counterparty.trim(),
    note: merged.note.trim(),
    classroomCode: (merged.classroomCode ?? '').trim(),
    category: (merged.category ?? '').trim(),
    block: (merged.block ?? '').trim(),
    done: merged.done ?? existing.done,
    id: existing.id,
    createdAt: existing.createdAt,
    updatedAt: nowISO(),
  };
  const db = await getDB();
  await db.put('transfers', updated);
  return updated;
}

/**
 * 登錄既有財產的異動（move／out／scrap）：以清冊現值快照編號、名稱與
 * 原位置，assets 本身不修改。scrap 時變更後位置與保管人固定為「報廢」。
 */
export async function createExistingAssetTransfer(input: {
  type: 'move' | 'out' | 'scrap';
  assetId: string;
  toLocation: string;
  fromCustodian: string;
  toCustodian: string;
  counterparty: string;
  note: string;
  classroomCode?: string;
  category?: string;
  block?: string;
  date: string;
}): Promise<Transfer> {
  const db = await getDB();
  const asset = (await db.get('assets', input.assetId)) as Asset | undefined;
  if (!asset) throw new Error('找不到這筆財產，請重新查詢後七碼。');
  const scrap = input.type === 'scrap';
  return createTransfer({
    type: input.type,
    assetNumber: asset.assetNumber,
    itemName: asset.itemName,
    assetId: asset.id,
    fromLocation: asset.originalLocation,
    toLocation: scrap ? '報廢' : input.toLocation,
    fromCustodian: input.fromCustodian,
    toCustodian: scrap ? '報廢' : input.toCustodian,
    counterparty: input.counterparty,
    note: input.note,
    classroomCode: input.classroomCode,
    category: input.category,
    block: input.block,
    date: input.date,
  });
}

/**
 * 登錄轉入／新增：在同一 transaction 內建立 assets 與 transfers。
 * 編號至少七碼且不可與既有清冊重複（沿用匯入清冊驗證規則）。
 */
export async function createIncomingTransfer(input: {
  type: 'in' | 'new';
  assetNumber: string;
  itemName: string;
  useUntil: string;
  toLocation: string;
  toCustodian: string;
  counterparty: string;
  note: string;
  classroomCode?: string;
  category?: string;
  block?: string;
  date: string;
}): Promise<{ asset: Asset; transfer: Transfer }> {
  const assetNumber = input.assetNumber.trim();
  if (assetNumber.length < 7) throw new Error('財產編號至少需七碼。');
  if (!input.itemName.trim()) throw new Error('請填寫財產名稱。');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    throw new Error('異動日期格式不正確（需 YYYY-MM-DD）。');
  }
  const db = await getDB();
  const tx = db.transaction(['assets', 'transfers'], 'readwrite');
  try {
    const existing = await tx.objectStore('assets').index('by-assetNumber').get(assetNumber);
    if (existing) throw new Error('財產編號已存在於原始清冊，不可重複登錄。');
    const now = nowISO();
    const asset: Asset = {
      id: newId(),
      assetNumber,
      suffix: suffixOf(assetNumber),
      itemName: input.itemName.trim(),
      useUntil: input.useUntil.trim(),
      originalLocation: input.toLocation.trim(),
      createdAt: now,
      updatedAt: now,
    };
    const transfer: Transfer = {
      id: newId(),
      type: input.type,
      assetNumber,
      itemName: asset.itemName,
      assetId: asset.id,
      fromLocation: '',
      toLocation: input.toLocation.trim(),
      fromCustodian: '',
      toCustodian: input.toCustodian.trim(),
      counterparty: input.counterparty.trim(),
      note: input.note.trim(),
      classroomCode: (input.classroomCode ?? '').trim(),
      category: (input.category ?? '').trim(),
      block: (input.block ?? '').trim(),
      date: input.date,
      done: false,
      createdAt: now,
      updatedAt: now,
    };
    await tx.objectStore('assets').put(asset);
    await tx.objectStore('transfers').put(transfer);
    await tx.done;
    return { asset, transfer };
  } catch (err) {
    void tx.done.catch(() => undefined);
    try { tx.abort(); } catch { /* already finished */ }
    throw err;
  }
}

/**
 * 刪除異動。move／out／scrap 只刪異動本身（out／scrap 刪除後財產自動
 * 恢復盤點）；in／new 若該財產已有盤點紀錄則拒絕，否則連同當初建立的
 * assets 一併刪除（同一 transaction）。
 */
export async function deleteTransfer(id: string): Promise<void> {
  const db = await getDB();
  const transfer = (await db.get('transfers', id)) as Transfer | undefined;
  if (!transfer) throw new Error('找不到這筆財產異動。');
  if (transfer.type !== 'in' && transfer.type !== 'new') {
    await db.delete('transfers', id);
    return;
  }
  const tx = db.transaction(['transfers', 'assets', 'inventoryRecords'], 'readwrite');
  try {
    const records = (await tx.objectStore('inventoryRecords').getAll()) as InventoryRecord[];
    if (records.some((r) => r.assetId === transfer.assetId)) {
      throw new Error('此財產已有盤點紀錄，不可刪除轉入／新增異動。');
    }
    await tx.objectStore('transfers').delete(id);
    await tx.objectStore('assets').delete(transfer.assetId);
    await tx.done;
  } catch (err) {
    void tx.done.catch(() => undefined);
    try { tx.abort(); } catch { /* already finished */ }
    throw err;
  }
}

// ---------- Backup / restore ----------
export async function exportBackup(): Promise<BackupData> {
  const db = await getDB();
  return {
    app: 'school-property-inventory',
    version: BACKUP_VERSION,
    exportedAt: nowISO(),
    assets: (await db.getAll('assets')) as Asset[],
    inventoryYears: (await db.getAll('inventoryYears')) as InventoryYear[],
    inventoryRecords: (await db.getAll('inventoryRecords')) as InventoryRecord[],
    unknownAssets: (await db.getAll('unknownAssets')) as UnknownAsset[],
    transfers: (await db.getAll('transfers')) as Transfer[],
  };
}

export function validateBackup(data: unknown): BackupData {
  if (!data || typeof data !== 'object') throw new Error('備份檔案格式不正確。');
  const d = data as Partial<BackupData>;
  if (d.app !== 'school-property-inventory') throw new Error('這不是本系統的備份檔案。');
  if (d.version !== BACKUP_VERSION) {
    throw new Error(`備份版本不支援（檔案版本 ${String(d.version)}，系統支援版本 ${BACKUP_VERSION}）。`);
  }
  for (const key of ['assets', 'inventoryYears', 'inventoryRecords', 'unknownAssets'] as const) {
    if (!Array.isArray(d[key])) throw new Error(`備份檔案缺少 ${key} 資料。`);
  }
  const locations = new Set(['A', 'B', 'C', 'D', 'E', 'F', null]);
  const assetIds = new Set<string>();
  const assetNumbers = new Set<string>();
  for (const a of d.assets!) {
    if (!a.id || typeof a.assetNumber !== 'string' || a.assetNumber.length < 7 || typeof a.itemName !== 'string') {
      throw new Error('備份中的財產資料不完整。');
    }
    if (assetIds.has(a.id) || assetNumbers.has(a.assetNumber)) throw new Error('備份中的財產編號重複。');
    assetIds.add(a.id);
    assetNumbers.add(a.assetNumber);
  }
  const yearIds = new Set<string>();
  for (const y of d.inventoryYears!) {
    if (!y.id || !y.yearName) throw new Error('備份中的年度資料不完整。');
    yearIds.add(y.id);
  }
  const recordKeys = new Set<string>();
  for (const r of d.inventoryRecords!) {
    if (
      !r.id || !yearIds.has(r.inventoryYearId) || !assetIds.has(r.assetId) ||
      (r.status !== 'found' && r.status !== 'missing') || !locations.has(r.newLocation) ||
      (r.status === 'found' && !r.newLocation) || typeof r.inventoriedAt !== 'string'
    ) {
      throw new Error('備份中的盤點紀錄不完整或參照不存在的年度/財產。');
    }
    const key = `${r.inventoryYearId}:${r.assetId}`;
    if (recordKeys.has(key)) throw new Error('備份中同一年度同一財產有重複盤點紀錄。');
    recordKeys.add(key);
  }
  const unknownKeys = new Set<string>();
  for (const u of d.unknownAssets!) {
    if (
      // Accept legacy six-digit scannedSuffix from older backups as well as seven.
      !u.id || !yearIds.has(u.inventoryYearId) || !/^\d{6,7}$/.test(u.scannedSuffix ?? '') ||
      typeof u.itemName !== 'string' || (u.status !== 'found' && u.status !== 'missing') ||
      !locations.has(u.newLocation) || typeof u.inventoriedAt !== 'string'
    ) {
      throw new Error('備份中的不明財產資料不完整或參照不存在的年度。');
    }
    const key = `${u.inventoryYearId}:${u.scannedSuffix}`;
    if (unknownKeys.has(key)) throw new Error('備份中同一年度同一後七碼有重複不明財產。');
    unknownKeys.add(key);
  }
  return d as BackupData;
}

/** Replace all data with the backup in one transaction; a failure leaves existing data intact. */
export async function restoreBackup(data: BackupData): Promise<void> {
  const valid = validateBackup(data);
  const db = await getDB();
  const tx = db.transaction(
    ['assets', 'inventoryYears', 'inventoryRecords', 'unknownAssets'],
    'readwrite',
  );
  try {
    await tx.objectStore('assets').clear();
    await tx.objectStore('inventoryYears').clear();
    await tx.objectStore('inventoryRecords').clear();
    await tx.objectStore('unknownAssets').clear();
    for (const a of valid.assets) await tx.objectStore('assets').put({ ...a, suffix: suffixOf(a.assetNumber) });
    for (const y of valid.inventoryYears) await tx.objectStore('inventoryYears').put(y);
    for (const r of valid.inventoryRecords) await tx.objectStore('inventoryRecords').put(r);
    for (const u of valid.unknownAssets) await tx.objectStore('unknownAssets').put(u);
    await tx.done;
  } catch (err) {
    tx.abort();
    throw err;
  }
}
