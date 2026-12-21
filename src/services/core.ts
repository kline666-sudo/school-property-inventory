import {
  LOCATIONS,
  type Asset,
  type ImportError,
  type ImportRow,
  type InventoryRecord,
  type LocationCode,
  type Stats,
  type Transfer,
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

// ---------- 財產異動（純函式） ----------

/** Parse a YYYY-MM-DD date string into its numeric parts, or throw. */
function parseDateParts(date: string): { year: number; month: number; day: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date ?? '').trim());
  if (!m) throw new Error(`日期格式不正確（需 YYYY-MM-DD）：${date}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error(`日期格式不正確（需 YYYY-MM-DD）：${date}`);
  }
  return { year, month, day };
}

/** Month key (YYYY-MM) of a YYYY-MM-DD date, for grouping transfers by month. */
export function monthKeyOf(date: string): string {
  const { year, month } = parseDateParts(date);
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * 學年度 of a YYYY-MM-DD date: August–December belong to 西元年 − 1911,
 * January–July to 西元年 − 1912. E.g. 2026-09 and 2027-03 are both 115 學年.
 */
export function schoolYearOf(date: string): number {
  const { year, month } = parseDateParts(date);
  return month >= 8 ? year - 1911 : year - 1912;
}

/** Asset ids excluded from inventory by an out (轉出) or scrap (報廢) transfer. */
export function excludedAssetIds(transfers: Transfer[]): Set<string> {
  const ids = new Set<string>();
  for (const t of transfers) {
    if (t.type === 'out' || t.type === 'scrap') ids.add(t.assetId);
  }
  return ids;
}

/**
 * 有效財產清單：排除已有轉出／報廢異動的財產。純推算，不修改 assets；
 * 刪除該筆轉出／報廢異動後，財產自動恢復。move／in／new 不排除。
 */
export function effectiveAssets(assets: Asset[], transfers: Transfer[]): Asset[] {
  const excluded = excludedAssetIds(transfers);
  if (excluded.size === 0) return assets;
  return assets.filter((a) => !excluded.has(a.id));
}

/**
 * 由財產名稱（含形式品名）推測轉移大項目分類，供異動頁面下拉選單預選。
 * 只回傳 TRANSFER_CATEGORIES 中的大項目；判斷不出時回傳空字串由使用者選。
 */
export function inferTransferCategory(itemName: string): string {
  const name = String(itemName ?? '');
  const upper = name.toUpperCase();
  const brand = upper.includes('ACER') ? 'Acer'
    : upper.includes('ASUS') || name.includes('華碩') ? 'ASUS'
    : upper.includes('PHILIPS') ? 'PHILIPS'
    : /(^|[^A-Z])HP([^A-Z]|$)/.test(upper) ? 'HP'
    : name.includes('捷元') ? '捷元'
    : '';
  const hasHost = /主機|個人電腦|主機系統/.test(name);
  const hasScreen = /螢幕|顯示器|觸控電視/.test(name);
  if (hasHost && hasScreen) {
    return brand === 'Acer' || brand === 'ASUS'
      ? `個人電腦整組（主機＋螢幕）（${brand}）`
      : '個人電腦整組（主機＋螢幕）（其他品牌）';
  }
  if (hasScreen) {
    return brand === 'Acer' || brand === 'ASUS' || brand === 'PHILIPS'
      ? `電腦螢幕（${brand}）`
      : '電腦螢幕（其他品牌）';
  }
  if (hasHost) {
    return brand ? `電腦主機（${brand}）` : '電腦主機（其他品牌）';
  }
  if (/伺服器/.test(name)) return '伺服器';
  if (/交換器|集線器/.test(name)) return '網路交換器';
  if (/無線.*基地台|基地台/.test(name)) return '無線網路基地台';
  if (/防火牆/.test(name)) return '防火牆';
  if (/區域網路|光纖/.test(name)) return '區域網路設備';
  if (/投影機/.test(name)) return '投影機／顯示設備';
  if (/印表機/.test(name)) return '印表機';
  if (/冷氣|空調/.test(name)) return '冷氣空調';
  return '';
}
