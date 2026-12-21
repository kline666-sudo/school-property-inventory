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

export type TransferType = 'move' | 'out' | 'scrap' | 'in' | 'new';

/**
 * 財產異動（財產變動表）。assetNumber / itemName 為異動當下快照，
 * 之後清冊變動不影響已登錄的異動與報表。位置與保管人為自由文字，
 * 不使用盤點的 A–F 代碼。月份與學年度不另存，由 date 推算。
 */
export interface Transfer {
  id: string;
  type: TransferType;
  assetNumber: string;
  itemName: string;
  /** 對應 assets.id；轉入、新增時為新建立的那筆。 */
  assetId: string;
  fromLocation: string;
  toLocation: string;
  fromCustodian: string;
  toCustodian: string;
  /** 轉出去向或轉入來源單位；其他類型可為空字串。 */
  counterparty: string;
  /** 文號或原因；可為空字串。 */
  note: string;
  /** 教室編號（選填）；舊紀錄可能沒有此欄位。 */
  classroomCode?: string;
  /** 轉移大項目分類（選填，如「電腦主機（Acer）」）；舊紀錄可能沒有。 */
  category?: string;
  /** 區塊（選填，如「電腦教室一」「機櫃」）；舊紀錄可能沒有。 */
  block?: string;
  /** 異動日期，YYYY-MM-DD。 */
  date: string;
  done: boolean;
  createdAt: string;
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
  transfers: Transfer[];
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

/**
 * 財產轉移大項目下拉選項：只列大項目與品牌，不列個別型號。
 * 依清冊類別整理（電腦主機／螢幕品牌含 Acer、ASUS、HP、捷元、PHILIPS），
 * 未列出的以「其他（自由填寫）」輸入。
 */
export const TRANSFER_CATEGORIES: string[] = [
  '電腦主機（Acer）',
  '電腦主機（ASUS）',
  '電腦主機（HP）',
  '電腦主機（捷元）',
  '電腦主機（其他品牌）',
  '電腦螢幕（Acer）',
  '電腦螢幕（ASUS）',
  '電腦螢幕（PHILIPS）',
  '電腦螢幕（其他品牌）',
  '個人電腦整組（主機＋螢幕）（Acer）',
  '個人電腦整組（主機＋螢幕）（ASUS）',
  '個人電腦整組（主機＋螢幕）（其他品牌）',
  '伺服器',
  '網路交換器',
  '無線網路基地台',
  '防火牆',
  '區域網路設備',
  '投影機／顯示設備',
  '印表機',
  '冷氣空調',
  '其他設備',
];

/**
 * 教室編號下拉選項，顯示「編號 名稱」。
 * 依 115 學年度教室平面配置圖整理；可選其他自由填寫。
 */
export const CLASSROOM_CODE_OPTIONS: string[] = [
  '1 知動教室',
  '3 廁所',
  '4 廁所',
  '7 廁所',
  '8 科任辦公室',
  '25 COCO班',
  '26 MOMO班',
  '27 YOYO班',
  '28 三丙',
  '29 三丁',
  '30 協同教室',
  '31 天使班',
  '32 音樂教室',
  '33 綜合教室',
  '34 輔導室',
  '35 健康中心',
  '36 休息室(一)',
  '37 辦公室',
  '39 資料室',
  '39 人事會計',
  '40 五甲',
  '41 五乙',
  '42 五丙',
  '43 五丁',
  '44 會議室',
  '45 校長室',
  '46 六甲',
  '47 六乙',
  '48 六丙',
  '49 自然一',
  '50 自然二',
  '51 六丁',
  '52 視聽教室',
  '53 英語教室',
  '54 三乙',
  '55 三甲',
  '56 潛能開發班',
  '58.59 圖書室',
  '60 休息室(二)',
  '61.62 電腦教室',
  '63 四丙',
  '64 四乙',
  '65 四甲',
  '66 潛能開發班',
  '67 教具室',
  '68 一甲',
  '69 一乙',
  '70 一丙',
  '71 一丁',
  '72 二甲',
  '73 二乙',
  '74 二丙',
  '75 二丁',
  '機房',
  '川堂',
];

/** 區塊下拉選項（依 115 學年度教室平面配置圖）；可選其他自由填寫。 */
export const BLOCK_OPTIONS: string[] = [
  '北棟A棟',
  '北棟B棟',
  '北棟C棟',
  '西棟A棟-1',
  '西棟A棟-2',
  '廚房',
  '司令台',
  '警衛室',
  '多功能活動中心',
  '遊戲器材區',
  '後校門',
  '前校門',
  '其他區塊',
];

/** 教室編號對應區塊（平面配置圖），選教室時自動帶入區塊。 */
export const CLASSROOM_BLOCK: Record<string, string> = {
  '1 知動教室': '北棟A棟', '3 廁所': '北棟A棟', '4 廁所': '北棟A棟',
  '7 廁所': '北棟A棟', '31 天使班': '北棟A棟', '32 音樂教室': '北棟A棟',
  '33 綜合教室': '北棟A棟', '52 視聽教室': '北棟A棟',
  '34 輔導室': '北棟B棟', '35 健康中心': '北棟B棟', '36 休息室(一)': '北棟B棟',
  '37 辦公室': '北棟B棟', '39 資料室': '北棟B棟', '39 人事會計': '北棟B棟',
  '40 五甲': '北棟B棟', '41 五乙': '北棟B棟', '42 五丙': '北棟B棟',
  '43 五丁': '北棟B棟', '44 會議室': '北棟B棟', '45 校長室': '北棟B棟',
  '46 六甲': '北棟B棟', '47 六乙': '北棟B棟', '48 六丙': '北棟B棟',
  '49 自然一': '北棟B棟', '50 自然二': '北棟B棟', '51 六丁': '北棟B棟',
  '川堂': '北棟B棟',
  '68 一甲': '北棟C棟', '69 一乙': '北棟C棟', '70 一丙': '北棟C棟',
  '71 一丁': '北棟C棟', '72 二甲': '北棟C棟', '73 二乙': '北棟C棟',
  '74 二丙': '北棟C棟', '75 二丁': '北棟C棟',
  '53 英語教室': '西棟A棟-1', '54 三乙': '西棟A棟-1', '55 三甲': '西棟A棟-1',
  '56 潛能開發班': '西棟A棟-1', '58.59 圖書室': '西棟A棟-1',
  '60 休息室(二)': '西棟A棟-1', '61.62 電腦教室': '西棟A棟-1',
  '63 四丙': '西棟A棟-1', '64 四乙': '西棟A棟-1', '機房': '西棟A棟-1',
  '8 科任辦公室': '西棟A棟-2', '25 COCO班': '西棟A棟-2',
  '26 MOMO班': '西棟A棟-2', '27 YOYO班': '西棟A棟-2', '28 三丙': '西棟A棟-2',
  '29 三丁': '西棟A棟-2', '30 協同教室': '西棟A棟-2', '65 四甲': '西棟A棟-2',
  '66 潛能開發班': '西棟A棟-2', '67 教具室': '西棟A棟-2',
};
