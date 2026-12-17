import * as XLSX from 'xlsx';
import { LOCATIONS, type Asset, type ImportRow, type LocationCode } from '../types';
import type { YearLists } from './core';

export interface ParsedSheet {
  headers: string[];
  rows: string[][];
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
  itemName: ['內容物名稱', '名稱', '品名', 'itemname', 'name'],
  useUntil: ['使用期限', '期限', 'useuntil'],
  originalLocation: ['原存放位置', '存放位置', '位置', 'originallocation', 'location'],
};

/** Parse an .xlsx/.csv ArrayBuffer into text cells, preserving leading zeros. */
export function parseSpreadsheet(data: ArrayBuffer): ParsedSheet {
  const bytes = new Uint8Array(data);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b; // .xlsx is a zip archive
  // CSV: decode as UTF-8 explicitly, otherwise Chinese text becomes mojibake.
  const wb = isZip
    ? XLSX.read(data, { type: 'array' })
    : XLSX.read(new TextDecoder('utf-8').decode(data).replace(/^\uFEFF/, ''), { type: 'string' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) throw new Error('檔案中沒有工作表。');
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
  });
  const text = aoa.map((row) => row.map((c) => String(c ?? '').trim()));
  const nonEmpty = text.filter((row) => row.some((c) => c !== ''));
  if (nonEmpty.length === 0) throw new Error('檔案沒有資料。');
  const [headers, ...rows] = nonEmpty;
  return { headers, rows };
}

export function guessMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = { assetNumber: -1, itemName: -1, useUntil: -1, originalLocation: -1 };
  (Object.keys(HEADER_HINTS) as (keyof ImportRow)[]).forEach((field) => {
    const idx = headers.findIndex((h) =>
      HEADER_HINTS[field].some((hint) => h.toLowerCase().includes(hint)),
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
    assetNumber: pick(row, mapping.assetNumber),
    itemName: pick(row, mapping.itemName),
    useUntil: pick(row, mapping.useUntil),
    originalLocation: pick(row, mapping.originalLocation),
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
    ...LOCATIONS.map((l) => [`${l} 區數量`, s.byLocation[l]] as (string | number)[]),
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
      ['輸入編號後六碼', '內容物名稱', '目前存放位置', '是否存在', '備註', '登記日期'],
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
