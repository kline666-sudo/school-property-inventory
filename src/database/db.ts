import { openDB, type IDBPDatabase } from 'idb';

export const DB_VERSION = 2;
let dbName = 'school-property-inventory';
let dbPromise: Promise<IDBPDatabase> | null = null;

/** Test hook: point the app at an isolated database. */
export function setDatabaseName(name: string) {
  dbName = name;
  dbPromise = null;
}

export function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(dbName, DB_VERSION, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          const assets = db.createObjectStore('assets', { keyPath: 'id' });
          assets.createIndex('by-assetNumber', 'assetNumber', { unique: true });
          assets.createIndex('by-suffix', 'suffix');
          db.createObjectStore('inventoryYears', { keyPath: 'id' });
          const records = db.createObjectStore('inventoryRecords', { keyPath: 'id' });
          records.createIndex('by-year', 'inventoryYearId');
          records.createIndex('by-year-asset', ['inventoryYearId', 'assetId'], { unique: true });
          const unknown = db.createObjectStore('unknownAssets', { keyPath: 'id' });
          unknown.createIndex('by-year', 'inventoryYearId');
          unknown.createIndex('by-year-suffix', ['inventoryYearId', 'scannedSuffix'], { unique: true });
        }
        if (oldVersion < 2) {
          const transfers = db.createObjectStore('transfers', { keyPath: 'id' });
          transfers.createIndex('by-date', 'date');
          transfers.createIndex('by-assetNumber', 'assetNumber');
        }
      },
    });
  }
  return dbPromise;
}

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function nowISO(): string {
  return new Date().toISOString();
}
