import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildTemplateWorkbook,
  buildYearWorkbook,
  guessMapping,
  parseSpreadsheet,
  rowsToImport,
} from '../src/services/excel';
import { buildYearLists, suffixOf } from '../src/services/core';
import type { Asset, InventoryRecord } from '../src/types';

const asset = (id: string, num: string, name: string): Asset => ({
  id, assetNumber: num, suffix: suffixOf(num), itemName: name,
  useUntil: '120/12/31', originalLocation: '原位置',
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
});

describe('Excel 匯入解析', () => {
  it('解析 xlsx 並保留財產編號前導零、自動欄位對應', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['財產編號', '內容物名稱', '使用期限', '原存放位置'],
      ['001234567890', '投影機', '120/12/31', '資訊教室'],
      ['111000001234', '平板電腦', '118/12/31', '圖書館'],
    ]);
    // mark number cells as text like a real register export
    ws['A2'].t = 's'; ws['A3'].t = 's';
    XLSX.utils.book_append_sheet(wb, ws, '清冊');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsed = parseSpreadsheet(buf);
    expect(parsed.headers).toEqual(['財產編號', '內容物名稱', '使用期限', '原存放位置']);
    const rows = rowsToImport(parsed.rows, guessMapping(parsed.headers));
    expect(rows[0].assetNumber).toBe('001234567890');
    expect(rows[1].assetNumber).toBe('111000001234');
    expect(rows[0].itemName).toBe('投影機');
  });

  it('解析 CSV', () => {
    const csv = '財產編號,內容物名稱,使用期限,原存放位置\n001234567890,投影機,120/12/31,資訊教室\n';
    const buf = new TextEncoder().encode(csv).buffer as ArrayBuffer;
    const parsed = parseSpreadsheet(buf);
    const rows = rowsToImport(parsed.rows, guessMapping(parsed.headers));
    expect(rows).toHaveLength(1);
    expect(rows[0].assetNumber).toBe('001234567890');
    expect(rows[0].itemName).toBe('投影機');
    expect(rows[0].originalLocation).toBe('資訊教室');
  });

  it('範本包含四個欄位表頭', () => {
    const wb = buildTemplateWorkbook();
    const ws = wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
    expect(aoa[0]).toEqual(['財產編號', '內容物名稱', '使用期限', '原存放位置']);
  });
});

describe('Excel 匯出', () => {
  it('年度工作簿含 10 張工作表且編號保留前導零', () => {
    const assets = [asset('1', '001234567890', '投影機'), asset('2', '111000001234', '平板')];
    const records: InventoryRecord[] = [{
      id: 'r1', inventoryYearId: 'y1', assetId: '1', status: 'found', newLocation: 'A',
      inventoriedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    }];
    const lists = buildYearLists(assets, records, []);
    const wb = buildYearWorkbook('115 學年度', lists);
    expect(wb.SheetNames).toEqual([
      '盤點統計', 'A區清冊', 'B區清冊', 'C區清冊', 'D區清冊', 'E區清冊', 'F區清冊',
      '不明財產清冊', '尚未盤點清冊', '已盤點但未找到清冊',
    ]);
    const aSheet = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['A區清冊'], { header: 1, raw: false });
    expect(aSheet[1][0]).toBe('001234567890');
    const pending = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['尚未盤點清冊'], { header: 1, raw: false });
    expect(pending[1][0]).toBe('111000001234');
    const stats = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['盤點統計'], { header: 1, raw: false });
    expect(stats).toContainEqual(['原始財產總數', '2']);
    expect(stats).toContainEqual(['盤點完成率', '50.0%']);
  });
});
