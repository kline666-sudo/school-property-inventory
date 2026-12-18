import {
  LOCATIONS,
  type Asset,
  type ImportError,
  type ImportRow,
  type InventoryRecord,
  type LocationCode,
  type Stats,
  type UnknownAsset,
} from '../types';

/** Last seven digits of an asset number, kept as text so leading zeros survive. */
export function suffixOf(assetNumber: string): string {
  const digits = String(assetNumber).replace(/\D/g, '');
  if (digits) return digits.slice(-7).padStart(7, '0');
  const n = String(assetNumber).trim();
  return n.length <= 7 ? n.padStart(7, '0') : n.slice(-7);
}

export type SuffixValidation =
  | { ok: true; suffix: string }
  | { ok: false; message: string };

export function validateSuffixInput(input: string): SuffixValidation {
  const v = String(input ?? '').trim();
  if (!v) return { ok: false, message: '請輸入財產編號後七碼。' };
  if (!/^\d{7}$/.test(v)) return { ok: false, message: '請輸入七位數字（財產編號後七碼）。' };
  return { ok: true, suffix: v };
}

export function searchBySuffix(assets: Asset[], suffix: string): Asset[] {
  // Compute from the full number so assets imported before the seven-digit
  // change (stored suffix is six digits) are still found without re-import.
  return assets.filter((a) => suffixOf(a.assetNumber) === suffix);
}

export function validateImportRows(
  rows: ImportRow[],
  existingNumbers: Set<string>,
): { valid: ImportRow[]; errors: ImportError[] } {
  const valid: ImportRow[] = [];
  const errors: ImportError[] = [];
  const seen = new Set<string>();
  rows.forEach((raw, i) => {
    const row: ImportRow = {
      assetNumber: String(raw.assetNumber ?? '').trim(),
      itemName: String(raw.itemName ?? '').trim(),
      useUntil: String(raw.useUntil ?? '').trim(),
      originalLocation: String(raw.originalLocation ?? '').trim(),
    };
    const rowIndex = i + 1;
    if (!row.assetNumber && !row.itemName && !row.useUntil && !row.originalLocation) return; // blank row
    if (!row.assetNumber) {
      errors.push({ rowIndex, assetNumber: '', message: '缺少財產編號' });
      return;
    }
    if (row.assetNumber.length < 7) {
      errors.push({ rowIndex, assetNumber: row.assetNumber, message: '財產編號至少需七碼' });
      return;
    }
    if (!row.itemName) {
      errors.push({ rowIndex, assetNumber: row.assetNumber, message: '缺少內容物名稱' });
      return;
    }
    if (seen.has(row.assetNumber)) {
      errors.push({ rowIndex, assetNumber: row.assetNumber, message: '財產編號在匯入檔案中重複' });
      return;
    }
    if (existingNumbers.has(row.assetNumber)) {
      errors.push({ rowIndex, assetNumber: row.assetNumber, message: '財產編號已存在於原始清冊，未重複匯入' });
      return;
    }
    seen.add(row.assetNumber);
    valid.push(row);
  });
  return { valid, errors };
}

export interface YearLists {
  byLocation: Record<LocationCode, Asset[]>;
  unknown: UnknownAsset[];
  notInventoried: Asset[];
  missing: { asset: Asset; record: InventoryRecord }[];
  stats: Stats;
}

export function buildYearLists(
  assets: Asset[],
  records: InventoryRecord[],
  unknown: UnknownAsset[],
): YearLists {
  const byLocation = Object.fromEntries(LOCATIONS.map((l) => [l, [] as Asset[]])) as Record<
    LocationCode,
    Asset[]
  >;
  const recordByAsset = new Map(records.map((r) => [r.assetId, r]));
  const missing: YearLists['missing'] = [];
  const notInventoried: Asset[] = [];
  let found = 0;
  for (const asset of assets) {
    const rec = recordByAsset.get(asset.id);
    if (!rec) {
      notInventoried.push(asset);
    } else if (rec.status === 'missing') {
      missing.push({ asset, record: rec });
    } else {
      found += 1;
      if (rec.newLocation) byLocation[rec.newLocation].push(asset);
    }
  }
  const byLocCount = Object.fromEntries(
    LOCATIONS.map((l) => [l, byLocation[l].length]),
  ) as Record<LocationCode, number>;
  const total = assets.length;
  const stats: Stats = {
    total,
    found,
    missing: missing.length,
    notInventoried: notInventoried.length,
    unknown: unknown.length,
    byLocation: byLocCount,
    completionRate: total === 0 ? 0 : (found + missing.length) / total,
  };
  const sortByNumber = (a: Asset, b: Asset) => a.assetNumber.localeCompare(b.assetNumber);
  LOCATIONS.forEach((l) => byLocation[l].sort(sortByNumber));
  notInventoried.sort(sortByNumber);
  missing.sort((a, b) => sortByNumber(a.asset, b.asset));
  return { byLocation, unknown, notInventoried, missing, stats };
}
