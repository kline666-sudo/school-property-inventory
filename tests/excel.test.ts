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

describe('學校財產盤點清冊 .xls 格式（合成假資料）', () => {
  // Fictional data reproducing the register layout: title rows, header row,
  // sub-header row, in-cell newlines, ROC dates. No real register data.
  const buildSchoolXls = () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['範例國民小學'],
      ['財產盤點清冊'],
      ['填單日期：115/01/01'],
      ['財產編號', '舊登錄號', '財產名稱', '形式\n品名', '單位', '數量', '總價', '購置日期',
        '使用年限', '已使用年限', '存放地點', '保管人員', '備註', '檢查情形', '入帳日期',
        '領用單位', '原始金額', '預留殘值', '累計折舊'],
      ['', '', '', '', '', '', '', '領用日期', '', '', '', '', '', '', '', '', '', '', ''],
      ['3140401-09\r\n\r\n3000054', '3000054-', '防火牆', '硬體式X100\r\n防火牆', '台', '1', '50000',
        '0921114 1081220', '5', '23年1月', '電腦教室一', 'aa77\r\n王小明', '機櫃上層', '', '', '', '', '', ''],
      ['3140101-03\r\n0001234', '0001234-', '投影機', '投影機', '台', '1', '30000',
        '1100305', '8', '5年', '自然教室', 'bb01\r\n陳小華', '', '', '', '', '', '', ''],
      [],
      ['', '', '無編號物品', '', '台', '1', '100', '', '', '', '倉庫', '', '', '', '', '', '', '', ''],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['空白範本']]), 'Sheet2');
    return XLSX.write(wb, { type: 'array', bookType: 'biff8' }) as ArrayBuffer;
  };

  it('偵測 .xls、定位表頭、跳過標題與子表頭列', () => {
    const parsed = parseSpreadsheet(buildSchoolXls());
    expect(parsed.detectedFormat).toBe('學校財產盤點清冊');
    expect(parsed.headers).toEqual(['財產編號', '內容物名稱', '使用期限', '原存放位置']);
    expect(parsed.rows).toHaveLength(3); // 2 data rows + 1 missing-number row; blank row skipped
  });

  it('編號正規化、名稱合併、使用期限、存放地點與備註', () => {
    const parsed = parseSpreadsheet(buildSchoolXls());
    const rows = rowsToImport(parsed.rows, guessMapping(parsed.headers));
    expect(rows[0].assetNumber).toBe('3140401-09-3000054');
    expect(suffixOf(rows[0].assetNumber)).toBe('3000054');
    expect(rows[0].itemName).toBe('防火牆（硬體式X100）');
    expect(rows[0].useUntil).toBe('購置 092/11/14・年限 5 年・約 097/11/14 到期');
    expect(rows[0].originalLocation).toBe('電腦教室一（備註：機櫃上層）');
    expect(rows[1].assetNumber).toBe('3140101-03-0001234');
    expect(suffixOf(rows[1].assetNumber)).toBe('0001234');
    expect(rows[1].itemName).toBe('投影機'); // duplicated form name dropped
    expect(rows[1].useUntil).toBe('購置 110/03/05・年限 8 年・約 118/03/05 到期');
    expect(rows[1].originalLocation).toBe('自然教室');
  });

  it('同格式 xlsx 亦可偵測；範本格式不受影響', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
      ['財產編號', '內容物名稱', '使用期限', '原存放位置'],
      ['001234567890', '投影機', '120/12/31', '資訊教室'],
    ]), '清冊');
    const parsed = parseSpreadsheet(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
    expect(parsed.detectedFormat).toBeUndefined();
    expect(rowsToImport(parsed.rows, guessMapping(parsed.headers))[0].assetNumber).toBe('001234567890');
  });
});
