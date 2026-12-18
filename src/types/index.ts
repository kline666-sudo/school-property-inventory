export type LocationCode = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
export const LOCATIONS: LocationCode[] = ['A', 'B', 'C', 'D', 'E', 'F'];
export const LOCATION_LABELS: Record<LocationCode, string> = {
  A: '三樓辦公區',
  B: '機櫃',
  C: '庫存電腦區',
  D: '電腦教室教學區',
  E: '一樓辦公區或公共區',
  F: '其他教室',
};
export type RecordStatus = 'found' | 'missing';

export interface Asset {
  id: string;
  assetNumber: string;
  suffix: string;
  itemName: string;
  useUntil: string;
  originalLocation: string;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryYear {
  id: string;
  yearName: string;
  createdAt: string;
}

export interface InventoryRecord {
  id: string;
  inventoryYearId: string;
  assetId: string;
  status: RecordStatus;
  newLocation: LocationCode | null;
  inventoriedAt: string;
  updatedAt: string;
}

export interface UnknownAsset {
  id: string;
  inventoryYearId: string;
  scannedSuffix: string;
  itemName: string;
  newLocation: LocationCode | null;
  status: RecordStatus;
  note: string;
  inventoriedAt: string;
  updatedAt: string;
}

export interface BackupData {
  app: 'school-property-inventory';
  version: number;
  exportedAt: string;
  assets: Asset[];
  inventoryYears: InventoryYear[];
  inventoryRecords: InventoryRecord[];
  unknownAssets: UnknownAsset[];
}

export interface ImportRow {
  assetNumber: string;
  itemName: string;
  useUntil: string;
  originalLocation: string;
}

export interface ImportError {
  rowIndex: number; // 1-based data row number
  assetNumber: string;
  message: string;
}

export interface Stats {
  total: number;
  found: number;
  missing: number;
  notInventoried: number;
  unknown: number;
  byLocation: Record<LocationCode, number>;
  completionRate: number; // 0..1, (found+missing)/total
}
