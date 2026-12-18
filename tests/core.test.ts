import { describe, expect, it } from 'vitest';
import {
  buildYearLists,
  searchBySuffix,
  suffixOf,
  validateImportRows,
  validateSuffixInput,
} from '../src/services/core';
import type { Asset, InventoryRecord, UnknownAsset } from '../src/types';

const asset = (id: string, num: string, name = '設備'): Asset => ({
  id, assetNumber: num, suffix: suffixOf(num), itemName: name,
  useUntil: '120/12/31', originalLocation: '原位置',
  createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
});
const record = (assetId: string, status: 'found' | 'missing', loc: InventoryRecord['newLocation']): InventoryRecord => ({
  id: `r-${assetId}`, inventoryYearId: 'y1', assetId, status, newLocation: loc,
  inventoriedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
});

describe('財產搜尋', () => {
  const assets = [asset('1', '001234567890'), asset('2', '999234567890'), asset('3', '111000001234')];
  it('正確輸入七碼找到財產', () => {
    expect(searchBySuffix(assets, '0001234')).toHaveLength(1);
  });
  it('查無資料回傳空陣列', () => {
    expect(searchBySuffix(assets, '7654321')).toEqual([]);
  });
  it('相同後七碼對應多筆，全部列出不自動選擇', () => {
    const found = searchBySuffix(assets, '4567890');
    expect(found.map((a) => a.id).sort()).toEqual(['1', '2']);
  });
  it('前導零正確保留與比對', () => {
    expect(suffixOf('001234567890')).toBe('4567890');
    expect(suffixOf('000000001234')).toBe('0001234');
    expect(assets[2].suffix).toBe('0001234');
  });
  it('非七位數字輸入被拒絕', () => {
    expect(validateSuffixInput('123456').ok).toBe(false);
    expect(validateSuffixInput('12345678').ok).toBe(false);
    expect(validateSuffixInput('12a4567').ok).toBe(false);
  });
  it('空白輸入被拒絕', () => {
    expect(validateSuffixInput('').ok).toBe(false);
    expect(validateSuffixInput('   ').ok).toBe(false);
  });
  it('七位數字含前導零通過', () => {
    expect(validateSuffixInput('0001234')).toEqual({ ok: true, suffix: '0001234' });
  });
});

describe('匯入驗證', () => {
  it('重複編號、缺漏欄位列入錯誤清單', () => {
    const { valid, errors } = validateImportRows(
      [
        { assetNumber: '0000001', itemName: '甲', useUntil: '', originalLocation: '' },
        { assetNumber: '0000001', itemName: '乙', useUntil: '', originalLocation: '' },
        { assetNumber: '', itemName: '丙', useUntil: '', originalLocation: '' },
        { assetNumber: '0000002', itemName: '', useUntil: '', originalLocation: '' },
        { assetNumber: '0000003', itemName: '丁', useUntil: '', originalLocation: '' },
      ],
      new Set(['0000003']),
    );
    expect(valid).toHaveLength(1);
    expect(errors).toHaveLength(4);
    expect(errors.map((e) => e.message)).toEqual([
      '財產編號在匯入檔案中重複',
      '缺少財產編號',
      '缺少內容物名稱',
      '財產編號已存在於原始清冊，未重複匯入',
    ]);
  });
});

describe('後台清冊與統計', () => {
  const assets = [
    asset('1', '100000000001'), asset('2', '100000000002'), asset('3', '100000000003'),
    asset('4', '100000000004'), asset('5', '100000000005'), asset('6', '100000000006'),
    asset('7', '100000000007'), asset('8', '100000000008'),
  ];
  const records = [
    record('1', 'found', 'A'), record('2', 'found', 'B'), record('3', 'found', 'C'),
    record('4', 'found', 'D'), record('5', 'found', 'E'), record('6', 'found', 'F'),
    record('7', 'missing', null),
  ];
  const unknown: UnknownAsset[] = [{
    id: 'u1', inventoryYearId: 'y1', scannedSuffix: '9999999', itemName: '不明物',
    newLocation: 'A', status: 'found', note: '',
    inventoriedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
  }];
  const lists = buildYearLists(assets, records, unknown);

  it('A–F 六個位置分類正確', () => {
    for (const loc of ['A', 'B', 'C', 'D', 'E', 'F'] as const) {
      expect(lists.byLocation[loc]).toHaveLength(1);
    }
  });
  it('未找到財產不會出現在 A–F 清冊', () => {
    const all = Object.values(lists.byLocation).flat();
    expect(all.some((a) => a.id === '7')).toBe(false);
    expect(lists.missing.map((m) => m.asset.id)).toEqual(['7']);
  });
  it('尚未盤點與未找到明確分開', () => {
    expect(lists.notInventoried.map((a) => a.id)).toEqual(['8']);
  });
  it('統計恆等式與完成率正確，不明財產不影響', () => {
    const s = lists.stats;
    expect(s.total).toBe(8);
    expect(s.found + s.missing + s.notInventoried).toBe(s.total);
    expect(Object.values(s.byLocation).reduce((a, b) => a + b, 0)).toBe(s.found);
    expect(s.unknown).toBe(1);
    expect(s.completionRate).toBeCloseTo(7 / 8);
  });
});
