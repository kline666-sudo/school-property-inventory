import * as XLSX from 'xlsx';
import { LOCATIONS, LOCATION_LABELS, type Asset, type ImportRow, type LocationCode } from '../types';
import type { YearLists } from './core';

export interface ParsedSheet {
  headers: string[];
  rows: string[][];
  /** Set when a known register layout was auto-detected and normalized. */
  detectedFormat?: string;
  sheetName?: string;
}

export type ColumnMapping = Record<keyof ImportRow, number>; // column index, -1 = none

export const FIELD_LABELS: Record<keyof ImportRow, string> = {
  assetNumber: '財產編號',
  itemName: '內容物名稱',
  useUntil: '使用期限',
  originalLocation: '原存放位置',
};

const HEADER_HINTS: Record<keyof ImportRow, string[]> = {
  assetNumber: ['財產編號', '編號', 'assetnumber', 'asset'],
  itemName: ['內容物名稱', '財產名稱', '名稱', '品名', 'itemname', 'name'],
  useUntil: ['使用期限', '期限', 'useuntil'],
  originalLocation: ['原存放位置', '存放地點', '存放位置', '位置', 'originallocation', 'location'],
};

/** Collapse all whitespace (incl. in-cell newlines) to single spaces. */
export function cleanCell(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Normalize an asset number that may contain in-cell newlines, e.g.
 * "3140401-09\r\n\r\n3000054" -> "3140401-09-3000054".
 * Segments are joined with '-' unless a hyphen already separates them.
 */
export function normalizeAssetNumber(value: unknown): string {
  const segments = String(value ?? '').split(/\s+/).filter(Boolean);
  let out = '';
  for (const seg of segments) {
    if (!out) out = seg;
    else if (out.endsWith('-') || seg.startsWith('-')) out += seg;
    else out += `-${seg}`;
  }
  return out.replace(/-+$/, '');
}

/** Merge 財產名稱 + 形式品名, dropping the duplicated name part. */
export function mergeItemName(name: unknown, form: unknown): string {
  const n = cleanCell(name);
  let f = cleanCell(form);
  if (n && f.includes(n)) f = cleanCell(f.replace(n, ' '));
  f = f.replace(/^[、,，;；/／-]+|[、,，;；/／-]+$/g, '').trim();
  if (!n) return f;
  if (!f || f === n || n.includes(f)) return n;
  return `${n}（${f}）`;
}

/** Parse a ROC (民國) date token like 0921114 or 92/11/14. Returns null if invalid. */
export function parseRocDate(token: string): { year: number; month: number; day: number } | null {
  const t = token.trim();
  let m = t.match(/^(\d{2,3})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) m = t.match(/^(\d{2,3})(\d{2})(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const rocText = (d: { year: number; month: number; day: number }) =>
  `${String(d.year).padStart(3, '0')}/${pad2(d.month)}/${pad2(d.day)}`;

/**
 * Build a readable useUntil text from 購置日期 + 使用年限 (years).
 * 購置日期 may hold two ROC dates ("0921114 1081220"); the first is the
 * purchase date. Expiry is shown as an estimate (約) to avoid overstating
 * precision: "購置 092/11/14・年限 5 年（約 097/11/14 到期）".
 */
export function formatUseUntil(purchaseRaw: unknown, yearsRaw: unknown): string {
  const firstToken = cleanCell(purchaseRaw).split(' ')[0] ?? '';
  const purchase = firstToken ? parseRocDate(firstToken) : null;
  const yearsMatch = cleanCell(yearsRaw).match(/^(\d+(?:\.\d+)?)/);
  const years = yearsMatch ? Number(yearsMatch[1]) : null;
  const parts: string[] = [];
  if (purchase) parts.push(`購置 ${rocText(purchase)}`);
  if (years !== null && years > 0) {
    parts.push(`年限 ${years} 年`);
    if (purchase && Number.isInteger(years)) {
      parts.push(`約 ${rocText({ ...purchase, year: purchase.year + years })} 到期`);
    }
  }
  return parts.join('・');
}

/** 存放地點 plus 備註, so placement notes stay visible during inventory. */
export function mergeLocation(location: unknown, note: unknown): string {
  const loc = cleanCell(location);
  const n = cleanCell(note);
  if (!n) return loc;
  return loc ? `${loc}（備註：${n}）` : `（備註：${n}）`;
}

const normHeader = (h: string) => cleanCell(h).replace(/\s/g, '');

/**
 * School register layout (學校財產盤點清冊 .xls): title rows, then a header
 * row with 財產編號/財產名稱/形式品名/購置日期/使用年限/存放地點/備註…,
 * a sub-header row, then data. Normalize each data row to the standard
 * four import columns so preview/mapping/validation work unchanged.
 */
function normalizeSchoolRegister(
  headers: string[],
  rows: string[][],
): { headers: string[]; rows: string[][] } | null {
  const idx = (name: string) => headers.findIndex((h) => normHeader(h) === name);
  const col = {
    assetNumber: idx('財產編號'),
    itemName: idx('財產名稱'),
    form: idx('形式品名'),
    purchase: idx('購置日期'),
    years: idx('使用年限'),
    location: idx('存放地點'),
    note: idx('備註'),
  };
  const isSchool =
    col.assetNumber >= 0 &&
    col.itemName >= 0 &&
    (col.form >= 0 || col.purchase >= 0 || col.years >= 0);
  if (!isSchool) return null;
  const pick = (row: string[], i: number) => (i >= 0 ? String(row[i] ?? '') : '');
  // Drop footer rows (totals/signatures): no name, location or term info.
  const normalized = rows.map((row) => [
    normalizeAssetNumber(pick(row, col.assetNumber)),
    mergeItemName(pick(row, col.itemName), pick(row, col.form)),
    formatUseUntil(pick(row, col.purchase), pick(row, col.years)),
    mergeLocation(pick(row, col.location), pick(row, col.note)),
  ]).filter((row) => row[1] !== '' || row[2] !== '' || row[3] !== '');
  return {
    headers: [FIELD_LABELS.assetNumber, FIELD_LABELS.itemName, FIELD_LABELS.useUntil, FIELD_LABELS.originalLocation],
    rows: normalized,
  };
}

/**
 * Parse an .xlsx/.xls/.csv ArrayBuffer into text cells, preserving leading
 * zeros. Scans the first 10 rows for a header row containing 財產編號
 * (skipping title rows), drops the sub-header row right below it when its
 * 財產編號 cell is blank, and auto-normalizes the school register layout.
 */
export function parseSpreadsheet(data: ArrayBuffer): ParsedSheet {
  const bytes = new Uint8Array(data);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b; // .xlsx is a zip archive
  const isOle2 = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0; // .xls
  // CSV: decode as UTF-8 explicitly, otherwise Chinese text becomes mojibake.
  const wb = isZip || isOle2
    ? XLSX.read(data, { type: 'array' })
    : XLSX.read(new TextDecoder('utf-8').decode(data).replace(/^\uFEFF/, ''), { type: 'string' });
  if (wb.SheetNames.length === 0) throw new Error('檔案中沒有工作表。');

  const readSheet = (name: string): string[][] => {
    const sheet = wb.Sheets[name];
    if (!sheet) return [];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: '' });
    return aoa
      .map((row) => row.map((c) => String(c ?? '')))
      .filter((row) => row.some((c) => c.trim() !== ''));
  };
  const findHeaderRow = (rows: string[][]) =>
    rows.slice(0, 10).findIndex((row) => row.some((c) => normHeader(c) === '財產編號'));

  // Prefer the first sheet that contains a 財產編號 header row.
  let sheetName = wb.SheetNames[0];
  let text = readSheet(sheetName);
  let headerIdx = findHeaderRow(text);
  if (headerIdx === -1) {
    for (const name of wb.SheetNames.slice(1)) {
      const candidate = readSheet(name);
      const idx = findHeaderRow(candidate);
      if (idx !== -1) {
        sheetName = name;
        text = candidate;
        headerIdx = idx;
        break;
      }
    }
  }
  if (text.length === 0) throw new Error('檔案沒有資料。');
  if (headerIdx === -1) headerIdx = 0;

  const headers = text[headerIdx].map((h) => cleanCell(h));
  let rows = text.slice(headerIdx + 1);
  // Sub-header row (e.g. 領用日期 under 購置日期): 財產編號 cell is blank.
  const assetCol = headers.findIndex((h) => normHeader(h) === '財產編號');
  if (rows.length > 0 && assetCol >= 0 && cleanCell(rows[0][assetCol]) === '') {
    rows = rows.slice(1);
  }

  const school = normalizeSchoolRegister(headers, rows);
  if (school) {
    return { ...school, detectedFormat: '學校財產盤點清冊', sheetName };
  }
  return {
    headers,
    rows: rows.map((row) => row.map((c) => c.trim())),
    sheetName,
  };
}

export function guessMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = { assetNumber: -1, itemName: -1, useUntil: -1, originalLocation: -1 };
  (Object.keys(HEADER_HINTS) as (keyof ImportRow)[]).forEach((field) => {
    const idx = headers.findIndex((h) =>
      HEADER_HINTS[field].some((hint) => normHeader(h).toLowerCase().includes(hint)),
    );
    mapping[field] = idx;
  });
  // Fallback: positional order 財產編號/內容物名稱/使用期限/原存放位置
  (Object.keys(mapping) as (keyof ImportRow)[]).forEach((field, i) => {
    if (mapping[field] === -1 && i < headers.length) mapping[field] = i;
  });
  return mapping;
}

export function rowsToImport(rows: string[][], mapping: ColumnMapping): ImportRow[] {
  const pick = (row: string[], idx: number) => (idx >= 0 ? String(row[idx] ?? '').trim() : '');
  return rows.map((row) => ({
    assetNumber: normalizeAssetNumber(pick(row, mapping.assetNumber)),
    itemName: cleanCell(pick(row, mapping.itemName)),
    useUntil: cleanCell(pick(row, mapping.useUntil)),
    originalLocation: cleanCell(pick(row, mapping.originalLocation)),
  }));
}

function sheetFromAOA(aoa: (string | number)[][]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  // Force text format on the first column so leading zeros survive in Excel.
  const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1');
  for (let r = range.s.r; r <= range.e.r; r++) {
    const cell = ws[XLSX.utils.encode_cell({ r, c: 0 })];
    if (cell) {
      cell.t = 's';
      cell.z = '@';
    }
  }
  ws['!cols'] = [{ wch: 24 }, { wch: 32 }, { wch: 16 }, { wch: 18 }, { wch: 24 }];
  return ws;
}

const assetRows = (assets: Asset[]) =>
  assets.map((a) => [a.assetNumber, a.itemName, a.useUntil]);

export function buildYearWorkbook(yearName: string, lists: YearLists): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const s = lists.stats;
  const statsAOA: (string | number)[][] = [
    ['盤點年度', yearName],
    ['原始財產總數', s.total],
    ['已找到', s.found],
    ['已盤點但未找到', s.missing],
    ['尚未盤點', s.notInventoried],
    ['不明財產', s.unknown],
    ...LOCATIONS.map((l) => [`${l}（${LOCATION_LABELS[l]}）數量`, s.byLocation[l]] as (string | number)[]),
    ['盤點完成率', s.total === 0 ? '—' : `${(s.completionRate * 100).toFixed(1)}%`],
  ];
  XLSX.utils.book_append_sheet(wb, sheetFromAOA(statsAOA), '盤點統計');
  for (const loc of LOCATIONS) {
    XLSX.utils.book_append_sheet(
      wb,
      sheetFromAOA([['財產編號', '內容物名稱', '使用期限'], ...assetRows(lists.byLocation[loc])]),
      `${loc}區清冊`,
    );
  }
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromAOA([
      ['輸入編號後七碼', '內容物名稱', '目前存放位置', '是否存在', '備註', '登記日期'],
      ...lists.unknown.map((u) => [
        u.scannedSuffix,
        u.itemName,
        u.newLocation ?? '',
        u.status === 'found' ? '存在' : '未找到',
        u.note,
        u.inventoriedAt.slice(0, 10),
      ]),
    ]),
    '不明財產清冊',
  );
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromAOA([
      ['財產編號', '內容物名稱', '使用期限', '原存放位置'],
      ...lists.notInventoried.map((a) => [a.assetNumber, a.itemName, a.useUntil, a.originalLocation]),
    ]),
    '尚未盤點清冊',
  );
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromAOA([
      ['財產編號', '內容物名稱', '使用期限', '原存放位置', '盤點日期'],
      ...lists.missing.map(({ asset, record }) => [
        asset.assetNumber,
        asset.itemName,
        asset.useUntil,
        asset.originalLocation,
        record.inventoriedAt.slice(0, 10),
      ]),
    ]),
    '已盤點但未找到清冊',
  );
  return wb;
}

export function buildLocationWorkbook(
  yearName: string,
  loc: LocationCode,
  assets: Asset[],
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromAOA([
      [`${yearName} ${loc}區清冊`],
      ['財產編號', '內容物名稱', '使用期限'],
      ...assetRows(assets),
    ]),
    `${loc}區清冊`,
  );
  return wb;
}

export function buildAssetsWorkbook(assets: Asset[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    sheetFromAOA([
      ['財產編號', '內容物名稱', '使用期限', '原存放位置'],
      ...assets.map((a) => [a.assetNumber, a.itemName, a.useUntil, a.originalLocation]),
    ]),
    '原始財產清冊',
  );
  return wb;
}

export function buildTemplateWorkbook(): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const ws = sheetFromAOA([
    ['財產編號', '內容物名稱', '使用期限', '原存放位置'],
    ['001234567890', '範例：投影機（請刪除此列）', '120/12/31', '資訊教室'],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, '財產清冊範本');
  return wb;
}

export function downloadWorkbook(wb: XLSX.WorkBook, filename: string) {
  XLSX.writeFile(wb, filename);
}

export function downloadText(text: string, filename: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
