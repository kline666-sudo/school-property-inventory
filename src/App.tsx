import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import {
  BLOCK_OPTIONS,
  CLASSROOM_BLOCK,
  CLASSROOM_CODE_OPTIONS,
  LOCATIONS,
  LOCATION_LABELS,
  TRANSFER_CATEGORIES,
  type Asset,
  type ImportError,
  type InventoryRecord,
  type InventoryYear,
  type LocationCode,
  type Transfer,
  type TransferType,
  type UnknownAsset,
} from './types';
import { buildYearLists, effectiveAssets, excludedAssetIds, inferTransferCategory, monthKeyOf, validateImportRows, validateSuffixInput } from './services/core';
import * as store from './services/store';
import {
  FIELD_LABELS,
  buildAssetsWorkbook,
  buildLocationWorkbook,
  buildTemplateWorkbook,
  buildYearWorkbook,
  downloadText,
  downloadWorkbook,
  guessMapping,
  parseSpreadsheet,
  rowsToImport,
  type ColumnMapping,
  type ParsedSheet,
} from './services/excel';

type Page = 'home' | 'inventory' | 'transfers' | 'labels' | 'results' | 'unknown' | 'pending' | 'missing' | 'database' | 'data' | 'years';
const NAV: { id: Page; label: string; short: string; icon: string }[] = [
  { id: 'home', label: '系統首頁', short: '首頁', icon: '⌂' },
  { id: 'inventory', label: '財產盤點', short: '盤點', icon: '✓' },
  { id: 'transfers', label: '財產異動', short: '異動', icon: '⇄' },
  { id: 'labels', label: '標籤列印', short: '標籤', icon: '🏷' },
  { id: 'results', label: '盤點成果', short: '成果', icon: '▦' },
  { id: 'unknown', label: '不明財產', short: '不明', icon: '？' },
  { id: 'pending', label: '尚未盤點', short: '尚未', icon: '◷' },
  { id: 'missing', label: '未找到財產', short: '未找到', icon: '✕' },
  { id: 'database', label: '年度資料庫', short: '資料庫', icon: '⛁' },
  { id: 'data', label: '資料管理', short: '資料', icon: '▤' },
  { id: 'years', label: '年度設定', short: '年度', icon: '⚙' },
];
const BOTTOM_NAV: Page[] = ['home', 'inventory', 'results', 'data', 'years'];
const MORE_NAV: Page[] = ['transfers', 'labels', 'unknown', 'pending', 'missing', 'database'];

const btn = 'inline-flex min-h-12 items-center justify-center rounded-2xl bg-blue-600 px-5 py-3 text-base font-bold text-white shadow-sm transition active:scale-[0.98] hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50';
const btnAlert = 'inline-flex min-h-12 items-center justify-center rounded-2xl bg-red-600 px-5 py-3 text-base font-bold text-white shadow-sm transition active:scale-[0.98] hover:bg-red-700 active:bg-red-800 disabled:opacity-50';
const btnWarn = 'inline-flex min-h-12 items-center justify-center rounded-2xl bg-amber-600 px-5 py-3 text-base font-bold text-white shadow-sm transition active:scale-[0.98] hover:bg-amber-700 active:bg-amber-800 disabled:opacity-50';
const btnGhost = 'inline-flex min-h-12 items-center justify-center rounded-2xl border-2 border-slate-300 bg-white px-5 py-3 text-base font-bold text-slate-700 transition active:scale-[0.98] hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50';
const input = 'min-h-12 w-full rounded-xl border-2 border-slate-300 bg-white px-3 py-2.5 text-base focus:border-blue-600 focus:outline-none';
const card = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_0_rgba(44,40,32,0.05)] sm:p-5';
const cardAlert = 'rounded-2xl border-[3px] border-red-600 bg-red-50 p-4 sm:p-5';
const cardWarn = 'rounded-2xl border-[3px] border-amber-600 bg-amber-50 p-4 sm:p-5';

// A–F 大按鈕格：一鍵點選，適合單手操作
function LocationPicker(props: {
  label: string;
  value: LocationCode | '';
  onChange: (v: LocationCode) => void;
  disabled?: boolean;
}) {
  return (
    <div>
      <span className="text-lg font-bold">{props.label}</span>
      <div role="radiogroup" aria-label={props.label} className="mt-2 grid grid-cols-3 gap-2.5">
        {LOCATIONS.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={props.value === l}
            disabled={props.disabled}
            onClick={() => props.onChange(l)}
            className={`min-h-20 rounded-2xl border-[3px] px-1 py-2.5 font-bold transition active:scale-[0.97] disabled:opacity-40 ${
              props.value === l
                ? 'border-blue-700 bg-blue-600 text-white shadow-md'
                : 'border-slate-300 bg-slate-50 text-slate-700 active:bg-slate-100'
            }`}
          >
            <span className="block text-3xl font-extrabold leading-none">{l}</span>
            <span className="mt-1.5 block text-[13px] font-bold leading-tight">{LOCATION_LABELS[l]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// 是否存在：兩個大按鈕切換
function ExistsToggle(props: { value: boolean; onChange: (v: boolean) => void }) {
  const base = 'h-16 flex-1 rounded-2xl border-[3px] text-xl font-extrabold transition active:scale-[0.98]';
  return (
    <div>
      <span className="text-lg font-bold">財產是否存在</span>
      <div role="radiogroup" aria-label="財產是否存在" className="mt-2 flex gap-2.5">
        <button type="button" role="radio" aria-checked={props.value} onClick={() => props.onChange(true)}
          className={`${base} ${props.value ? 'border-green-700 bg-green-600 text-white shadow-md' : 'border-slate-300 bg-slate-50 text-slate-600 active:bg-slate-100'}`}>
          ✓ 存在
        </button>
        <button type="button" role="radio" aria-checked={!props.value} onClick={() => props.onChange(false)}
          className={`${base} ${!props.value ? 'border-red-700 bg-red-600 text-white shadow-md' : 'border-slate-300 bg-slate-50 text-slate-600 active:bg-slate-100'}`}>
          ✕ 未找到
        </button>
      </div>
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  if (rows.length === 0) return <p className="py-4 text-slate-500">目前沒有資料。</p>;
  return (
    <>
      {/* 手機：卡片式，不需橫向捲動 */}
      <ul className="space-y-3 md:hidden">
        {rows.map((row, i) => (
          <li key={i} className="rounded-xl border-2 border-slate-200 bg-slate-50 p-3.5">
            {row.map((c, j) => (
              <div key={j} className="flex gap-2 py-0.5">
                <span className="w-24 shrink-0 text-sm text-slate-500">{head[j]}</span>
                <span className="min-w-0 break-words font-medium">{c}</span>
              </div>
            ))}
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto md:block">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-slate-500">
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-slate-100">
              {row.map((c, j) => (
                <td key={j} className="px-3 py-2">{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
        </table>
      </div>
    </>
  );
}

export default function App() {
  const [page, setPage] = useState<Page>('home');
  const [years, setYears] = useState<InventoryYear[]>([]);
  const [yearId, setYearId] = useState<string>('');
  const [assets, setAssets] = useState<Asset[]>([]);
  const [records, setRecords] = useState<InventoryRecord[]>([]);
  const [unknown, setUnknown] = useState<UnknownAsset[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [notice, setNotice] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);

  const year = years.find((y) => y.id === yearId);
  // 有效財產：轉出／報廢財產與其盤點紀錄不計入盤點清單與統計（恆等式成立）
  const effective = useMemo(() => effectiveAssets(assets, transfers), [assets, transfers]);
  const lists = useMemo(() => {
    const excluded = excludedAssetIds(transfers);
    return buildYearLists(effective, records.filter((r) => !excluded.has(r.assetId)), unknown);
  }, [effective, records, unknown, transfers]);

  const refresh = useCallback(async (keepYearId?: string) => {
    const [ys, as, ts] = await Promise.all([store.listYears(), store.listAssets(), store.listTransfers()]);
    setYears(ys);
    setAssets(as);
    setTransfers(ts);
    const yid = keepYearId ?? yearId ?? ys[ys.length - 1]?.id ?? '';
    const effective = ys.some((y) => y.id === yid) ? yid : (ys[ys.length - 1]?.id ?? '');
    setYearId(effective);
    if (effective) {
      const [rs, us] = await Promise.all([store.listRecords(effective), store.listUnknown(effective)]);
      setRecords(rs);
      setUnknown(us);
    } else {
      setRecords([]);
      setUnknown([]);
    }
  }, [yearId]);

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const switchYear = async (id: string) => {
    setYearId(id);
    const [rs, us] = await Promise.all([store.listRecords(id), store.listUnknown(id)]);
    setRecords(rs);
    setUnknown(us);
  };

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 4000);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-base text-slate-800">
      <header className="sticky top-0 z-30 border-b-2 border-slate-200 bg-white/90 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-3 sm:gap-3">
          <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-blue-600 text-lg font-extrabold text-white">✓</span>
          <h1 className="text-base font-extrabold tracking-wide sm:text-lg">學校財產年度盤點管理系統</h1>
          <div className="ml-auto flex items-center gap-2">
            <label htmlFor="year-select" className="hidden text-sm text-slate-500 sm:inline">盤點年度</label>
            <select
              id="year-select"
              aria-label="盤點年度"
              className="min-h-11 rounded-xl border-2 border-slate-300 bg-white px-3 py-2 text-base font-bold"
              value={yearId}
              onChange={(e) => void switchYear(e.target.value)}
            >
              {years.length === 0 && <option value="">尚未建立年度</option>}
              {years.map((y) => (
                <option key={y.id} value={y.id}>{y.yearName}</option>
              ))}
            </select>
          </div>
        </div>
        <nav aria-label="主選單" className="mx-auto hidden max-w-6xl flex-wrap gap-1 px-4 pb-3 md:flex">
          {NAV.map((n) => (
            <button
              key={n.id}
              onClick={() => setPage(n.id)}
              className={`min-h-11 rounded-full px-4 py-2 font-bold ${
                page === n.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {n.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-3 py-4 pb-28 sm:px-4 sm:py-6 md:pb-6">
        {notice && (
          <div role="status" className="mb-4 flex items-start gap-2.5 rounded-2xl border-[3px] border-green-600 bg-green-50 px-4 py-3 text-lg font-bold text-green-800">
            <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-green-600 text-base font-extrabold text-white">✓</span>
            <span>{notice}</span>
          </div>
        )}
        {page === 'home' && (
          <HomePage years={years} year={year} lists={lists} assetCount={assets.length}
            onGo={setPage} onSwitchYear={(id) => void switchYear(id)} />
        )}
        {page === 'inventory' && (
          <InventoryPage key={yearId} year={year} lists={lists} onSaved={async (m) => { flash(m); await refresh(yearId); }} />
        )}
        {page === 'transfers' && (
          <TransfersPage assets={assets} transfers={transfers}
            onChanged={async (m) => { flash(m); await refresh(yearId); }} />
        )}
        {page === 'labels' && <LabelsPage assets={effective} />}
        {page === 'results' && <ResultsPage year={year} lists={lists} />}
        {page === 'database' && <DatabasePage years={years} assets={effective} transfers={transfers} currentYearId={yearId} />}
        {page === 'unknown' && (
          <UnknownPage year={year} unknown={unknown} onChanged={async (m) => { flash(m); await refresh(yearId); }} />
        )}
        {page === 'pending' && (
          <section className={card}>
            <h2 className="mb-3 text-xl font-bold">尚未盤點清冊（{lists.notInventoried.length} 筆）</h2>
            <p className="mb-3 text-sm text-slate-500">原始清冊中，本年度完全沒有盤點紀錄的財產。尚未盤點不等於未找到。</p>
            <Table head={['財產編號', '內容物名稱', '使用期限', '原存放位置']}
              rows={lists.notInventoried.map((a) => [a.assetNumber, a.itemName, a.useUntil, a.originalLocation])} />
          </section>
        )}
        {page === 'missing' && (
          <section className={lists.missing.length > 0 ? cardAlert : card}>
            <h2 className="mb-3 text-xl font-extrabold text-red-700">✕ 已盤點但未找到清冊（{lists.missing.length} 筆）</h2>
            <Table head={['財產編號', '內容物名稱', '使用期限', '原存放位置', '盤點日期']}
              rows={lists.missing.map(({ asset, record }) => [
                asset.assetNumber, asset.itemName, asset.useUntil, asset.originalLocation,
                record.inventoriedAt.slice(0, 10),
              ])} />
          </section>
        )}
        {page === 'data' && (
          <DataPage assets={assets} year={year} lists={lists}
            onChanged={async (m) => { flash(m); await refresh(yearId); }} />
        )}
        {page === 'years' && (
          <YearsPage years={years} currentId={yearId}
            onChanged={async (m, yid) => { flash(m); await refresh(yid ?? yearId); }}
            onSwitchYear={(id) => void switchYear(id)} />
        )}
      </main>
      <footer className="mx-auto hidden max-w-6xl px-4 pb-8 text-sm text-slate-400 md:block">
        資料保存在本裝置瀏覽器的 IndexedDB，請定期於「資料管理」備份 JSON。
      </footer>

      {/* 手機底部固定導覽列 */}
      {moreOpen && (
        <div className="fixed inset-x-0 bottom-0 z-40 md:hidden">
          <button aria-label="關閉更多選單" className="fixed inset-0 bg-black/30" onClick={() => setMoreOpen(false)} />
          <div className="relative mx-3 mb-[calc(4.5rem+env(safe-area-inset-bottom))] rounded-3xl border-2 border-slate-200 bg-white p-2 shadow-xl">
            {MORE_NAV.map((id) => {
              const n = NAV.find((x) => x.id === id)!;
              return (
                <button key={id}
                  onClick={() => { setPage(id); setMoreOpen(false); }}
                  className={`flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 text-left text-lg font-bold ${page === id ? 'bg-blue-600 text-white' : 'text-slate-700 active:bg-slate-100'}`}>
                  <span aria-hidden className="text-xl">{n.icon}</span>{n.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <nav aria-label="手機導覽"
        className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="grid grid-cols-6">
          {BOTTOM_NAV.map((id) => {
            const n = NAV.find((x) => x.id === id)!;
            const active = page === id;
            return (
              <button key={id} onClick={() => { setPage(id); setMoreOpen(false); }}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-16 flex-col items-center justify-center gap-1 py-1.5 ${active ? 'font-extrabold text-blue-700' : 'text-slate-500 active:bg-slate-100'}`}>
                <span aria-hidden className={`grid h-8 w-12 place-items-center rounded-full text-xl leading-none ${active ? 'bg-blue-600 text-white' : ''}`}>{n.icon}</span>
                <span className="text-[13px] leading-none">{n.short}</span>
              </button>
            );
          })}
          <button onClick={() => setMoreOpen((v) => !v)} aria-expanded={moreOpen}
            className={`flex min-h-16 flex-col items-center justify-center gap-1 py-1.5 ${MORE_NAV.includes(page) ? 'font-extrabold text-blue-700' : 'text-slate-500 active:bg-slate-100'}`}>
            <span aria-hidden className={`grid h-8 w-12 place-items-center rounded-full text-xl leading-none ${MORE_NAV.includes(page) ? 'bg-blue-600 text-white' : ''}`}>≡</span>
            <span className="text-[13px] leading-none">更多</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

function StatsGrid({ lists }: { lists: ReturnType<typeof buildYearLists> }) {
  const s = lists.stats;
  // 現場作業型：完成率是大數字錨點；未找到／不明財產有筆數時飽和跳色，正常時安靜。
  type Tone = 'normal' | 'anchor' | 'found' | 'alert' | 'warn';
  const items: { label: string; value: string; tone: Tone }[] = [
    { label: '盤點完成率', value: s.total === 0 ? '—' : `${(s.completionRate * 100).toFixed(1)}%`, tone: 'anchor' },
    { label: '原始財產總數', value: String(s.total), tone: 'normal' },
    { label: '已找到', value: String(s.found), tone: 'found' },
    { label: '已盤點但未找到', value: String(s.missing), tone: s.missing > 0 ? 'alert' : 'normal' },
    { label: '尚未盤點', value: String(s.notInventoried), tone: 'normal' },
    { label: '不明財產', value: String(s.unknown), tone: s.unknown > 0 ? 'warn' : 'normal' },
    ...LOCATIONS.map((l) => ({ label: `${l}（${LOCATION_LABELS[l]}）`, value: String(s.byLocation[l]), tone: 'normal' as Tone })),
  ];
  const toneClass: Record<Tone, string> = {
    normal: 'border-slate-200 bg-white text-slate-800',
    anchor: 'border-blue-700 bg-blue-600 text-white',
    found: 'border-green-200 bg-green-50 text-green-800',
    alert: 'border-red-600 bg-red-50 text-red-700',
    warn: 'border-amber-600 bg-amber-50 text-amber-800',
  };
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map(({ label, value, tone }) => (
        <div key={label} className={`rounded-2xl border-2 p-4 text-center ${toneClass[tone]}`}>
          <div className={`font-extrabold tabular-nums ${tone === 'anchor' ? 'text-4xl' : 'text-3xl'}`}>{value}</div>
          <div className={`mt-1 text-sm font-bold ${tone === 'anchor' ? 'text-blue-100' : 'opacity-70'}`}>{label}</div>
        </div>
      ))}
    </div>
  );
}

function HomePage(props: {
  years: InventoryYear[];
  year?: InventoryYear;
  lists: ReturnType<typeof buildYearLists>;
  assetCount: number;
  onGo: (p: Page) => void;
  onSwitchYear: (id: string) => void;
}) {
  const [progress, setProgress] = useState<Record<string, string>>({});
  useEffect(() => {
    void (async () => {
      const out: Record<string, string> = {};
      for (const y of props.years) {
        const c = await store.countYearRecords(y.id);
        out[y.id] = `已盤點 ${c.records} 筆、不明財產 ${c.unknown} 筆`;
      }
      setProgress(out);
    })();
  }, [props.years]);

  return (
    <div className="space-y-5">
      <section className={card}>
        <h2 className="text-2xl font-extrabold">系統首頁</h2>
        <p className="mt-2 text-slate-600">
          原始財產清冊目前共 {props.assetCount} 筆
          {props.year ? `；目前年度「${props.year.yearName}」進度如下。` : '；請先到「年度設定」建立盤點年度。'}
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button className={`${btn} min-h-16 w-full text-xl font-extrabold sm:w-auto`} onClick={() => props.onGo('inventory')}>✓ 開始財產盤點</button>
          <button className={`${btnGhost} min-h-14 text-lg`} onClick={() => props.onGo('data')}>匯入財產清冊</button>
          <button className={`${btnGhost} min-h-14 text-lg`} onClick={() => props.onGo('years')}>年度設定</button>
        </div>
      </section>
      {props.year && <StatsGrid lists={props.lists} />}
      <section className={card}>
        <h3 className="mb-3 font-bold">各年度盤點進度</h3>
        {props.years.length === 0 ? (
          <p className="text-slate-500">尚未建立任何盤點年度。</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {props.years.map((y) => (
              <li key={y.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="font-medium">{y.yearName}</span>
                <span className="text-sm text-slate-500">{progress[y.id] ?? '…'}</span>
                <button className={`${btnGhost} ml-auto`} onClick={() => props.onSwitchYear(y.id)}>
                  切換到此年度
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// BarcodeDetector 型別（部分瀏覽器內建，TS lib 尚未涵蓋）
interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorLike { detect: (source: CanvasImageSource) => Promise<DetectedBarcode[]> }
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;
function barcodeDetectorCtor(): BarcodeDetectorCtor | null {
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return ctor && 'mediaDevices' in navigator ? ctor : null;
}

function InventoryPage(props: {
  year?: InventoryYear;
  lists: ReturnType<typeof buildYearLists>;
  onSaved: (msg: string) => Promise<void>;
}) {
  const [suffix, setSuffix] = useState('');
  const [matches, setMatches] = useState<Asset[] | null>(null);
  const [selected, setSelected] = useState<Asset | null>(null);
  const [notFoundSuffix, setNotFoundSuffix] = useState<string | null>(null);
  const [location, setLocation] = useState<LocationCode | ''>('');
  const [exists, setExists] = useState(true);
  const [error, setError] = useState('');
  const [uName, setUName] = useState('');
  const [uLocation, setULocation] = useState<LocationCode | ''>('');
  const [uExists, setUExists] = useState(true);
  const [uNote, setUNote] = useState('');
  const [uExisting, setUExisting] = useState<UnknownAsset | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimer = useRef<number | undefined>(undefined);
  const zxingControls = useRef<IScannerControls | null>(null);
  const [scanning, setScanning] = useState(false);
  // 有相機 API 就顯示掃碼鈕：Android Chrome 用內建 BarcodeDetector，
  // iPhone Safari 等不支援 BarcodeDetector 的瀏覽器改用 ZXing 解碼。
  const [scanSupported] = useState(() => 'mediaDevices' in navigator);

  const autoStarted = useRef(false);
  useEffect(() => {
    inputRef.current?.focus();
    // 進入盤點頁自動開啟相機掃描（iOS 會自動跳出相機權限詢問，仍需使用者按允許）
    if (!autoStarted.current && props.year && 'mediaDevices' in navigator) {
      autoStarted.current = true;
      void startScan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => stopScan(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const stopScan = () => {
    window.clearInterval(scanTimer.current);
    zxingControls.current?.stop();
    zxingControls.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  };

  const handleScanned = (raw: string) => {
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 7) {
      const suffix7 = digits.slice(-7);
      stopScan();
      setSuffix(suffix7);
      void search(suffix7);
    }
  };

  const startScan = async () => {
    const Ctor = barcodeDetectorCtor();
    setError('');
    if (!Ctor) {
      // iPhone Safari 等：用 ZXing 從相機畫面解碼（QR code 與一維條碼皆可）
      try {
        setScanning(true);
        await new Promise((r) => window.setTimeout(r, 50));
        const reader = new BrowserMultiFormatReader();
        zxingControls.current = await reader.decodeFromConstraints(
          { video: { facingMode: 'environment' }, audio: false },
          videoRef.current ?? undefined,
          (result) => { if (result) handleScanned(result.getText()); },
        );
      } catch {
        stopScan();
        setError('無法開啟相機（權限被拒或無相機），請允許相機權限後再試，或手動輸入後七碼。');
      }
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }, audio: false,
      });
      streamRef.current = stream;
      setScanning(true);
      // 等 video 元素掛載後再綁定串流
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      }, 50);
      const detector = new Ctor({ formats: ['code_128', 'code_39', 'ean_13', 'ean_8', 'qr_code', 'itf', 'codabar'] });
      scanTimer.current = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        void detector.detect(video).then((codes) => {
          const digits = codes[0]?.rawValue.replace(/\D/g, '') ?? '';
          if (digits.length >= 7) {
            const suffix7 = digits.slice(-7);
            stopScan();
            setSuffix(suffix7);
            void search(suffix7);
          }
        }).catch(() => undefined);
      }, 300);
    } catch {
      stopScan();
      setError('無法開啟相機（權限被拒或無相機），請手動輸入後七碼。');
    }
  };

  if (!props.year) {
    return <section className={card}><p>請先到「年度設定」建立並選擇盤點年度。</p></section>;
  }
  const year = props.year;
  const s = props.lists.stats;

  const resetForm = () => {
    setSuffix(''); setMatches(null); setSelected(null); setNotFoundSuffix(null);
    setLocation(''); setExists(true); setError('');
    setUName(''); setULocation(''); setUExists(true); setUNote(''); setUExisting(undefined);
    inputRef.current?.focus();
  };

  const search = async (override?: string) => {
    setError('');
    // Reset per-item form state so a previous item's choices never carry over.
    setLocation(''); setExists(true);
    setUName(''); setULocation(''); setUExists(true); setUNote(''); setUExisting(undefined);
    const v = validateSuffixInput(override ?? suffix);
    if (!v.ok) { setError(v.message); return; }
    const found = await store.searchAssetsBySuffix(v.suffix);
    setSelected(null);
    if (found.length === 0) {
      setMatches([]);
      setNotFoundSuffix(v.suffix);
      const existing = await store.findUnknown(year.id, v.suffix);
      setUExisting(existing);
      if (existing) {
        setUName(existing.itemName);
        setULocation(existing.newLocation ?? '');
        setUExists(existing.status === 'found');
        setUNote(existing.note);
      }
    } else {
      setNotFoundSuffix(null);
      setMatches(found);
      if (found.length === 1) setSelected(found[0]);
    }
  };

  const save = async () => {
    if (!selected) return;
    try {
      await store.saveRecord({
        inventoryYearId: year.id,
        assetId: selected.id,
        status: exists ? 'found' : 'missing',
        newLocation: exists && location ? location : null,
      });
      await props.onSaved(`已儲存盤點：${selected.assetNumber} ${selected.itemName}（${exists ? `存在，位置 ${location}` : '未找到'}）`);
      resetForm();
    } catch (e) {
      setError(e instanceof Error ? e.message : '儲存失敗');
    }
  };

  const saveUnknown = async () => {
    if (!notFoundSuffix) return;
    try {
      await store.saveUnknown({
        inventoryYearId: year.id,
        scannedSuffix: notFoundSuffix,
        itemName: uName,
        newLocation: uExists && uLocation ? uLocation : null,
        status: uExists ? 'found' : 'missing',
        note: uNote,
      });
      await props.onSaved(`已登記不明財產：後七碼 ${notFoundSuffix}`);
      resetForm();
    } catch (e) {
      setError(e instanceof Error ? e.message : '儲存失敗');
    }
  };

  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-extrabold">財產盤點</h2>
            <p className="mt-1 font-medium text-slate-500">
              {year.yearName}｜已盤點 {s.found + s.missing} / {s.total} 筆
            </p>
          </div>
          <div className="text-right">
            <div className="text-5xl font-black leading-none tabular-nums text-blue-700">{(s.completionRate * 100).toFixed(1)}%</div>
            <div className="mt-1 text-sm font-bold text-slate-500">盤點完成率</div>
          </div>
        </div>
        <div className="mt-4 h-5 overflow-hidden rounded-full border border-slate-300 bg-slate-100" role="progressbar"
          aria-valuenow={Math.round(s.completionRate * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="盤點完成率">
          <div className="h-full rounded-full bg-green-500 transition-all duration-500"
            style={{ width: `${Math.min(100, s.completionRate * 100)}%` }} />
        </div>
        <label htmlFor="suffix-input" className="mt-6 block text-lg font-bold">請輸入財產編號後七碼</label>
        <div className="mt-2 flex gap-2">
          <input
            id="suffix-input"
            ref={inputRef}
            className="min-w-0 flex-1 rounded-2xl border-[3px] border-slate-300 bg-slate-50 px-3 py-4 text-center text-4xl font-extrabold tabular-nums tracking-[0.18em] focus:border-blue-600 focus:bg-white focus:outline-none sm:text-5xl"
            inputMode="numeric"
            autoComplete="off"
            enterKeyHint="search"
            maxLength={7}
            placeholder="3001234"
            value={suffix}
            onChange={(e) => {
              const v = e.target.value.replace(/[^\d]/g, '').slice(0, 7);
              setSuffix(v);
              if (v.length === 7) void search(v);
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') void search(); }}
          />
          <button className={`${btn} min-h-[76px] shrink-0 px-6 text-2xl font-extrabold`} onClick={() => void search()}>查詢</button>
        </div>
        {scanSupported && !scanning && (
          <button className={`${btnGhost} mt-3 min-h-16 w-full border-blue-600 bg-blue-50 text-xl font-extrabold text-blue-700`} onClick={() => void startScan()}>
            📷 掃描條碼
          </button>
        )}
        {scanning && (
          <div className="mt-3">
            <video ref={videoRef} playsInline muted className="aspect-[4/3] w-full rounded-2xl border-[3px] border-slate-800 bg-black object-cover" />
            <p className="mt-2 text-center text-slate-600">將財產標籤條碼對準鏡頭，掃到後自動查詢後七碼。</p>
            <button className={`${btnGhost} mt-2 min-h-16 w-full text-xl`} onClick={stopScan}>取消掃描</button>
          </div>
        )}
        {error && <p role="alert" className="mt-3 rounded-2xl border-[3px] border-red-600 bg-red-50 px-4 py-3 text-lg font-bold text-red-700">{error}</p>}
      </section>

      {matches !== null && matches.length > 1 && !selected && (
        <section className={card}>
          <h3 className="text-lg font-extrabold">有多筆財產後七碼相同，請確認正確項目：</h3>
          <ul className="mt-3 space-y-2">
            {matches.map((a) => (
              <li key={a.id}>
                <button className={`${btnGhost} min-h-16 w-full justify-start text-left text-lg`} onClick={() => setSelected(a)}>
                  {a.assetNumber}｜{a.itemName}｜原存放位置：{a.originalLocation || '（未填）'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {selected && (
        <section className={exists ? card : cardAlert}>
          <h3 className="text-lg font-extrabold">財產資料</h3>
          <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div><dt className="text-sm font-bold text-slate-500">內容物名稱</dt><dd className="text-2xl font-extrabold leading-snug">{selected.itemName}</dd></div>
            <div><dt className="text-sm font-bold text-slate-500">完整財產編號</dt><dd className="break-all text-xl font-bold tabular-nums">{selected.assetNumber}</dd></div>
            <div><dt className="text-sm font-bold text-slate-500">使用期限</dt><dd className="font-medium">{selected.useUntil || '（未填）'}</dd></div>
            <div><dt className="text-sm font-bold text-slate-500">原存放位置</dt><dd className="font-medium">{selected.originalLocation || '（未填）'}</dd></div>
          </dl>
          <div className="mt-5 space-y-5">
            <ExistsToggle value={exists} onChange={setExists} />
            {exists
              ? <LocationPicker label="目前實際存放位置" value={location} onChange={setLocation} />
              : <p className="rounded-xl border-2 border-red-600 bg-white px-4 py-3 text-lg font-bold text-red-700">✕ 將記錄為「已盤點但未找到」，不需選擇位置。</p>}
          </div>
          <div className="sticky bottom-20 mt-6 md:bottom-4">
            <button className={`${exists ? btn : btnAlert} min-h-[72px] w-full text-2xl font-extrabold shadow-lg`} onClick={() => void save()}>儲存本次盤點</button>
          </div>
        </section>
      )}

      {notFoundSuffix && (
        <section className={cardWarn}>
          <p className="rounded-xl bg-amber-600 px-4 py-3 text-lg font-extrabold text-white">
            ⚠ 不明財產：此財產編號不在目前個人保管清冊內，已列入不明財產登記。
          </p>
          {uExisting && (
            <p className="mt-3 text-sm text-slate-600">
              此後七碼（{notFoundSuffix}）本年度已登記過，儲存將更新原有紀錄，不會重複新增。
            </p>
          )}
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="font-medium">輸入編號後七碼</label>
              <input className={`${input} mt-1`} value={notFoundSuffix} readOnly />
            </div>
            <div>
              <label htmlFor="u-name" className="font-medium">內容物名稱（手動填寫）</label>
              <input id="u-name" className={`${input} mt-1`} value={uName} onChange={(e) => setUName(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <ExistsToggle value={uExists} onChange={setUExists} />
            </div>
            {uExists && (
              <div className="sm:col-span-2">
                <LocationPicker label="目前存放位置" value={uLocation} onChange={setULocation} />
              </div>
            )}
            <div className="sm:col-span-2">
              <label htmlFor="u-note" className="font-medium">備註（選填）</label>
              <input id="u-note" className={`${input} mt-1`} value={uNote} onChange={(e) => setUNote(e.target.value)} />
            </div>
          </div>
          <div className="sticky bottom-20 mt-6 md:bottom-4">
            <button className={`${btnWarn} min-h-[72px] w-full text-2xl font-extrabold shadow-lg`} onClick={() => void saveUnknown()}>
            {uExisting ? '更新不明財產登記' : '儲存不明財產登記'}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}


const TRANSFER_LABELS: Record<TransferType, string> = {
  move: '位置／保管人異動',
  out: '轉出',
  scrap: '報廢',
  in: '轉入',
  new: '新增（新購）',
};

/** 下拉式選單＋「其他（自由填寫）」：選其他時顯示文字輸入框。 */
function SelectOrOther(props: {
  ariaLabel: string;
  value: string;
  options: string[];
  placeholder: string;
  onChange: (v: string) => void;
}) {
  const isOther = props.value !== '' && !props.options.includes(props.value);
  const [otherMode, setOtherMode] = useState(isOther);
  const selectValue = otherMode ? '__other__' : props.value;
  return (
    <div className="space-y-2">
      <select aria-label={props.ariaLabel} className={input} value={selectValue}
        onChange={(e) => {
          if (e.target.value === '__other__') { setOtherMode(true); props.onChange(''); }
          else { setOtherMode(false); props.onChange(e.target.value); }
        }}>
        <option value="">{props.placeholder}</option>
        {props.options.map((o) => <option key={o} value={o}>{o}</option>)}
        <option value="__other__">其他（自由填寫）</option>
      </select>
      {otherMode && (
        <input aria-label={`${props.ariaLabel}（其他）`} className={input} value={props.value}
          placeholder="請自行填寫" onChange={(e) => props.onChange(e.target.value)} />
      )}
    </div>
  );
}

function TransfersPage(props: {
  assets: Asset[];
  transfers: Transfer[];
  onChanged: (msg: string) => Promise<void>;
}) {
  const today = new Date();
  const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const todayStr = `${currentMonth}-${String(today.getDate()).padStart(2, '0')}`;
  const [month, setMonth] = useState(currentMonth);
  const [type, setType] = useState<TransferType>('move');
  const [date, setDate] = useState(todayStr);
  const [suffix, setSuffix] = useState('');
  const [matches, setMatches] = useState<Asset[]>([]);
  const [selected, setSelected] = useState<Asset | null>(null);
  const [assetNumber, setAssetNumber] = useState('');
  const [itemName, setItemName] = useState('');
  const [useUntil, setUseUntil] = useState('');
  const [fromCustodian, setFromCustodian] = useState('');
  const [toLocation, setToLocation] = useState('');
  const [toCustodian, setToCustodian] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [classroomCode, setClassroomCode] = useState('');
  const [category, setCategory] = useState('');
  const [block, setBlock] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const suffixRef = useRef<HTMLInputElement>(null);
  const numberRef = useRef<HTMLInputElement>(null);

  const incoming = type === 'in' || type === 'new';
  const monthTransfers = props.transfers.filter((t) => monthKeyOf(t.date) === month);
  // 變更後位置建議只列教室「編號 名稱」，不帶入清冊原位置的備註／文號文字。
  const locationSuggestions = CLASSROOM_CODE_OPTIONS;
  const custodianSuggestions = useMemo(() => [...new Set(
    props.transfers.flatMap((t) => [t.fromCustodian, t.toCustodian]).filter((v) => v && v !== '報廢'),
  )].sort(), [props.transfers]);

  const resetForm = () => {
    setSuffix(''); setMatches([]); setSelected(null);
    setAssetNumber(''); setItemName(''); setUseUntil('');
    setFromCustodian(''); setToLocation(''); setToCustodian('');
    setCounterparty(''); setClassroomCode(''); setCategory(''); setBlock(''); setNote(''); setError('');
    (incoming ? numberRef : suffixRef).current?.focus();
  };

  const search = async (override?: string) => {
    setError('');
    const v = validateSuffixInput(override ?? suffix);
    if (!v.ok) { setError(v.message); return; }
    const found = await store.searchAssetsBySuffix(v.suffix);
    setMatches(found);
    setSelected(found.length === 1 ? found[0] : null);
    if (found.length === 1) setCategory(inferTransferCategory(found[0].itemName));
    if (found.length === 0) setError('查無此後七碼的財產，請確認編號。');
  };

  const save = async () => {
    setError('');
    try {
      if (incoming) {
        await store.createIncomingTransfer({
          type, assetNumber, itemName: itemName || category, useUntil, toLocation, toCustodian,
          counterparty, note, classroomCode, category, block, date,
        });
      } else {
        if (!selected) { setError('請先輸入後七碼查詢並選擇財產。'); return; }
        await store.createExistingAssetTransfer({
          type, assetId: selected.id, toLocation, fromCustodian, toCustodian,
          counterparty, note, classroomCode, category, block, date,
        });
      }
      setMonth(monthKeyOf(date));
      await props.onChanged(`已儲存財產異動（${TRANSFER_LABELS[type]}）。`);
      resetForm();
    } catch (e) {
      setError(e instanceof Error ? e.message : '儲存失敗');
    }
  };

  const field = (label: string, node: React.ReactNode) => (
    <div>
      <label className="font-medium">{label}</label>
      <div className="mt-1">{node}</div>
    </div>
  );

  return (
    <div className="space-y-5">
      <section className={card}>
        <h2 className="text-xl font-bold">財產異動</h2>
        <p className="mt-2 text-sm text-slate-600">
          登錄位置／保管人異動、轉出、報廢、轉入與新增。轉出與報廢的財產會自盤點清單與統計排除，刪除該筆異動即恢復。
        </p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {field('異動類型', (
            <select aria-label="異動類型" className={input} value={type}
              onChange={(e) => { setType(e.target.value as TransferType); setError(''); }}>
              {(Object.keys(TRANSFER_LABELS) as TransferType[]).map((t) => (
                <option key={t} value={t}>{TRANSFER_LABELS[t]}</option>
              ))}
            </select>
          ))}
          {field('異動日期', (
            <input aria-label="異動日期" type="date" className={input} value={date}
              onChange={(e) => setDate(e.target.value)} />
          ))}
        </div>

        {!incoming && (
          <div className="mt-4">
            <label htmlFor="transfer-suffix" className="font-medium">財產編號後七碼</label>
            <div className="mt-1 flex gap-2">
              <input id="transfer-suffix" ref={suffixRef} className={`${input} min-w-0 flex-1 text-center text-2xl font-bold tracking-[0.2em]`}
                inputMode="numeric" autoComplete="off" maxLength={7} placeholder="3001234"
                value={suffix}
                onChange={(e) => {
                  const v = e.target.value.replace(/[^\d]/g, '').slice(0, 7);
                  setSuffix(v); setSelected(null); setMatches([]);
                  if (v.length === 7) void search(v);
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') void search(); }} />
              <button className={`${btn} shrink-0`} onClick={() => void search()}>查詢</button>
            </div>
            {matches.length > 1 && !selected && (
              <ul className="mt-3 space-y-2">
                {matches.map((a) => (
                  <li key={a.id}>
                    <button className={`${btnGhost} w-full justify-start text-left`} onClick={() => { setSelected(a); setCategory(inferTransferCategory(a.itemName)); }}>
                      {a.assetNumber}｜{a.itemName}｜目前位置：{a.originalLocation || '（未填）'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {selected && (
              <dl className="mt-3 grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-3">
                <div><dt className="text-sm text-slate-500">完整財產編號</dt><dd className="font-medium">{selected.assetNumber}</dd></div>
                <div><dt className="text-sm text-slate-500">財產名稱</dt><dd className="font-medium">{selected.itemName}</dd></div>
                <div><dt className="text-sm text-slate-500">目前位置</dt><dd className="font-medium">{selected.originalLocation || '（未填）'}</dd></div>
              </dl>
            )}
          </div>
        )}

        {incoming && (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {field('完整財產編號', (
              <input aria-label="完整財產編號" ref={numberRef} className={input} value={assetNumber}
                onChange={(e) => setAssetNumber(e.target.value)} autoComplete="off" />
            ))}
            {field('轉移項目（大項目）', (
              <SelectOrOther ariaLabel="轉移項目" value={category} options={TRANSFER_CATEGORIES}
                placeholder="請選擇大項目（電腦主機／螢幕等）"
                onChange={(v) => { setCategory(v); setItemName(v); }} />
            ))}
            {field('使用期限', (
              <input aria-label="使用期限" className={input} value={useUntil}
                onChange={(e) => setUseUntil(e.target.value)} placeholder="例如 120/12/31" />
            ))}
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {!incoming && field('原保管人', (
            <input aria-label="原保管人" className={input} list="custodian-suggestions" value={fromCustodian}
              onChange={(e) => setFromCustodian(e.target.value)} />
          ))}
          {field('變更後位置', (
            <input aria-label="變更後位置" className={input} list="location-suggestions"
              value={type === 'scrap' ? '報廢' : toLocation} disabled={type === 'scrap'}
              placeholder="請選擇教室（編號 名稱）"
              onChange={(e) => {
                setToLocation(e.target.value);
                if (CLASSROOM_CODE_OPTIONS.includes(e.target.value)) {
                  setClassroomCode(e.target.value);
                  if (CLASSROOM_BLOCK[e.target.value]) setBlock(CLASSROOM_BLOCK[e.target.value]);
                }
              }} />
          ))}
          {field('保管人', (
            <input aria-label="保管人" className={input} list="custodian-suggestions"
              value={type === 'scrap' ? '報廢' : toCustodian} disabled={type === 'scrap'}
              onChange={(e) => setToCustodian(e.target.value)} />
          ))}
          {(type === 'out' || type === 'in') && field(type === 'out' ? '轉出去向單位' : '轉入來源單位', (
            <input aria-label={type === 'out' ? '轉出去向單位' : '轉入來源單位'} className={input}
              value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
          ))}
          {!incoming && field('轉移項目（大項目）', (
            <SelectOrOther ariaLabel="轉移項目" value={category} options={TRANSFER_CATEGORIES}
              placeholder="請選擇大項目（電腦主機／螢幕等）" onChange={setCategory} />
          ))}
          {field('教室編號（選填）', (
            <SelectOrOther ariaLabel="教室編號" value={classroomCode} options={CLASSROOM_CODE_OPTIONS}
              placeholder="請選擇教室編號"
              onChange={(v) => { setClassroomCode(v); if (CLASSROOM_BLOCK[v]) setBlock(CLASSROOM_BLOCK[v]); }} />
          ))}
          {field('區塊（選填）', (
            <SelectOrOther ariaLabel="區塊" value={block} options={BLOCK_OPTIONS}
              placeholder="請選擇區塊" onChange={setBlock} />
          ))}
          {field('文號／備註（選填）', (
            <input aria-label="文號／備註" className={input} value={note}
              onChange={(e) => setNote(e.target.value)} />
          ))}
        </div>
        <datalist id="location-suggestions">
          {locationSuggestions.map((v) => <option key={v} value={v} />)}
        </datalist>
        <datalist id="custodian-suggestions">
          {custodianSuggestions.map((v) => <option key={v} value={v} />)}
        </datalist>
        {error && <p role="alert" className="mt-3 rounded-2xl border-[3px] border-red-600 bg-red-50 px-4 py-3 text-lg font-bold text-red-700">{error}</p>}
        <button className={`${btn} mt-5 min-h-14 w-full text-xl`} onClick={() => void save()}>
          儲存異動
        </button>
      </section>

      <section className={card}>
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-lg font-bold">異動列表（{monthTransfers.length} 筆）</h3>
          <label className="ml-auto flex items-center gap-2 text-sm text-slate-600">
            月份
            <input aria-label="月份" type="month" className="min-h-11 rounded-xl border-2 border-slate-300 bg-white px-3 py-2 text-base font-bold"
              value={month} onChange={(e) => setMonth(e.target.value || currentMonth)} />
          </label>
        </div>
        {monthTransfers.length === 0 ? (
          <p className="py-4 text-slate-500">本月尚無財產異動。</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {monthTransfers.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                <label className="flex min-h-11 items-center gap-2 font-medium">
                  <input type="checkbox" className="h-5 w-5" checked={t.done}
                    aria-label={`是否完成 ${t.assetNumber}`}
                    onChange={async (e) => {
                      await store.updateTransfer(t.id, { done: e.target.checked });
                      await props.onChanged(e.target.checked ? '已標記完成。' : '已取消完成標記。');
                    }} />
                  是否完成
                </label>
                <span className="rounded bg-blue-50 px-2 py-0.5 text-sm font-medium text-blue-700">
                  {TRANSFER_LABELS[t.type]}
                </span>
                <span className="font-medium">{t.assetNumber}｜{t.itemName}</span>
                <span className="text-sm text-slate-600">
                  {t.date}｜{t.fromLocation || '—'} → {t.toLocation || '—'}
                  {t.toCustodian ? `｜保管人：${t.toCustodian}` : ''}
                  {t.counterparty ? `｜${t.type === 'out' ? '去向' : '來源'}：${t.counterparty}` : ''}
                  {t.category ? `｜項目：${t.category}` : ''}
                  {t.classroomCode ? `｜教室編號：${t.classroomCode}` : ''}
                  {t.block ? `｜區塊：${t.block}` : ''}
                  {t.note ? `｜${t.note}` : ''}
                </span>
                <button className="ml-auto min-h-11 px-3 font-medium text-red-600 hover:underline"
                  onClick={async () => {
                    if (!window.confirm(`確定刪除這筆異動？${t.assetNumber} ${t.itemName}（${TRANSFER_LABELS[t.type]}）`)) return;
                    try {
                      await store.deleteTransfer(t.id);
                      await props.onChanged('已刪除財產異動。');
                    } catch (e) {
                      setError(e instanceof Error ? e.message : '刪除失敗');
                    }
                  }}>刪除</button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// 熱感應安全版：QR 與文字縮小，四邊留 2.5mm 安全邊距，避免印不下/截斷（A4 維持放大版）
// qr：QR 邊長 mm；namePt/numberPt：名稱/編號字級
const A42_SIZES = [
  { id: '50x30', w: 50, h: 30, qr: 20, namePt: 10, numberPt: 9.5, label: '50 × 30 mm（建議）' },
  { id: '50x40', w: 50, h: 40, qr: 22, namePt: 11, numberPt: 10, label: '50 × 40 mm' },
  { id: '40x30', w: 40, h: 30, qr: 20, namePt: 9.5, numberPt: 9, label: '40 × 30 mm（寫定預設）' },
  { id: '30x20', w: 30, h: 20, qr: 12, namePt: 7.5, numberPt: 7, label: '30 × 20 mm（小標籤）' },
] as const;
// Phomemo A42：203 dpi，1 mm = 203/25.4 ≈ 7.992 px
const mmToPx203 = (mm: number) => Math.round((mm / 25.4) * 203);

function LabelsPage({ assets }: { assets: Asset[] }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [qrSvgs, setQrSvgs] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<'a42' | 'a4'>('a42');
  const [sizeId, setSizeId] = useState<string>('40x30'); // 寫定：使用者標籤紙 40×30mm，A42 直接輸出
  const [exporting, setExporting] = useState(false);
  const [labelPngs, setLabelPngs] = useState<Record<string,string>>({});
  const size = A42_SIZES.find((x) => x.id === sizeId) ?? A42_SIZES[0];
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter((a) => a.assetNumber.toLowerCase().includes(q) || a.itemName.toLowerCase().includes(q) || a.originalLocation.toLowerCase().includes(q));
  }, [assets, query]);
  const chosen = useMemo(() => assets.filter((a) => selected.has(a.id)), [assets, selected]);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const next: Record<string, string> = {};
      for (const a of chosen) {
        next[a.id] = await QRCode.toString(a.assetNumber.slice(-7), { type: 'svg', margin: 1, errorCorrectionLevel: 'L' });
      }
      if (!cancelled) setQrSvgs(next);
    })();
    return () => { cancelled = true; };
  }, [chosen]);
  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // A42 直接列印：先把標籤畫成 203dpi 黑白 PNG 再送印，避免 SVG/文字在驅動端變空白
  const makeLabelCanvas = async (a: Asset) => {
    const W = mmToPx203(size.w); const H = mmToPx203(size.h);
    const canvas = document.createElement('canvas');
      canvas.width = W; canvas.height = H;
      const ctx = canvas.getContext('2d'); if (!ctx) return null;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#000'; ctx.textBaseline = 'top';
      // 新排版：QR 左側、後七碼 18 號字在 QR 下方、文字 14 號在右側。
      // A42 40×30 放不下原字級，依 40×30 基準等比縮放：文字約 10pt、編號約 13.5pt（仍大於文字）。
      const scale = Math.min(W / 320, H / 240);
      const pad = Math.round(14 * scale);
      const qrSize = Math.round(138 * scale);
      const qrCanvas = document.createElement('canvas');
      await QRCode.toCanvas(qrCanvas, a.assetNumber.slice(-7), { width: qrSize, margin: 1, errorCorrectionLevel: 'L' });
      ctx.drawImage(qrCanvas, pad, pad, qrSize, qrSize);
      const numberPx = Math.round(38 * scale); // 40×30 時約 13.5pt
      ctx.font = `bold ${numberPx}px monospace`; ctx.textAlign = 'center';
      ctx.fillText(a.assetNumber.slice(-7), pad + qrSize / 2, pad + qrSize + Math.round(6 * scale), qrSize + Math.round(16 * scale));
      ctx.textAlign = 'left';
      const tx = pad + qrSize + Math.round(14 * scale); const tw = W - tx - pad;
      const textPx = Math.round(28 * scale); // 40×30 時約 10pt
      const lineH = textPx + Math.round(6 * scale);
      let y = pad;
      ctx.font = `${textPx}px sans-serif`;
      ctx.fillText('日南國小', tx, y, tw); y += lineH;
      ctx.font = `bold ${textPx}px sans-serif`;
      let line = '';
      const lines: string[] = [];
      for (const ch of a.itemName) {
        if (ctx.measureText(line + ch).width > tw && line) { lines.push(line); line = ch; } else line += ch;
      }
      if (line) lines.push(line);
      for (const l of lines) { if (y + textPx > H - pad) break; ctx.fillText(l, tx, y, tw); y += lineH; }
      if (a.originalLocation && y + textPx <= H - pad) { ctx.font = `${textPx}px sans-serif`; ctx.fillText(a.originalLocation, tx, y, tw); }
      return canvas;
  };
  useEffect(() => {
    if (mode !== 'a42') return;
    let cancelled = false;
    void (async () => {
      const next: Record<string,string> = {};
      for (const a of chosen) { const c = await makeLabelCanvas(a); if (c) next[a.id] = c.toDataURL('image/png'); }
      if (!cancelled) setLabelPngs(next);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen, sizeId, mode]);
  const exportPngs = async () => {
    setExporting(true);
    try {
      for (const a of chosen) {
        const canvas = await makeLabelCanvas(a); if (!canvas) continue;
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
        if (!blob) continue;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = `label-${a.assetNumber}-${size.w}x${size.h}mm-203dpi.png`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        await new Promise((r) => setTimeout(r, 350));
      }
    } finally { setExporting(false); }
  };

  const printLabels = () => {
    if (mode !== 'a42') { window.print(); return; }
    const w = window.open('', '_blank');
    if (!w) { window.print(); return; }
    const imgs = chosen.map((a) => labelPngs[a.id] ? `<div class="p"><img src="${labelPngs[a.id]}"></div>` : '').join('');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>A42 40x30</title><style>@page{size:${size.w}mm ${size.h}mm;margin:0}html,body{margin:0;padding:0}.p{width:${size.w}mm;height:${size.h}mm;page-break-after:always;overflow:hidden}.p:last-child{page-break-after:auto}img{width:${size.w}mm;height:${size.h}mm;display:block}</style></head><body>${imgs}<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`);
    w.document.close();
  };

  return (
    <section className={card}>
      {mode === 'a42' && (
        <style>{`@media print { @page { size: ${size.w}mm ${size.h}mm; margin: 0; } }`}</style>
      )}
      <div className="label-print-hide">
        <h2 className="mb-1 text-xl font-bold">財產標籤列印</h2>
        <div className="mb-3 flex flex-wrap gap-2" role="radiogroup" aria-label="輸出設備">
          <button className={mode === 'a42' ? btn : btnGhost} onClick={() => setMode('a42')}>Phomemo A42 熱感應標籤機</button>
          <button className={mode === 'a4' ? btn : btnGhost} onClick={() => setMode('a4')}>A4 標籤貼紙（3×7cm）</button>
        </div>
        {mode === 'a42' ? (
          <div className="mb-3 rounded-xl border-2 border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed">
            <p><strong>Phomemo A42</strong>：直接熱感應（免墨水）、203 dpi、標籤寬度 20–50mm。最大寬 50mm，放不下 4×6 吋物流面單。熱感應版 QR 與文字已縮小、四邊留 2.5mm 安全邊距，避免印不下或截斷。</p>
            <label className="mt-2 block font-bold">標籤尺寸
              <select aria-label="A42 標籤尺寸" className={`${input} mt-1`} value={sizeId} onChange={(e) => setSizeId(e.target.value)}>
                {A42_SIZES.map((x) => <option key={x.id} value={x.id}>{x.label}（{mmToPx203(x.w)} × {mmToPx203(x.h)} px @203dpi）</option>)}
              </select>
            </label>
            <ul className="mt-2 list-disc pl-5">
              <li><strong>Mac 列印：</strong>用 USB-C 線連接 A42（電腦端不能用系統藍牙當一般印表機），安裝 Labelife 軟體與 A42 驅動後，按下方「列印標籤」選 A42，紙張已寫定 {size.w}×{size.h}mm、邊界無、縮放 100%（Chrome 首次需手選 A42，之後會記住）；或「匯出 PNG」後在 Labelife 匯入圖片批次列印。</li>
              <li><strong>手機／平板：</strong>藍牙連接後用 Phomemo／Labelife App，匯入下方匯出的 PNG（203 dpi 實際像素）列印。</li>
              <li><strong>存成 PDF：</strong>按「列印標籤」在列印視窗選「另存為 PDF」，每張標籤一頁（{size.w}×{size.h}mm），可再匯入 Labelife。</li>
            </ul>
          </div>
        ) : (
          <p className="mb-3 text-sm text-slate-500">用一般印表機印 A4 標籤貼紙（一頁 2 欄 × 9 列，共 18 張）。列印時選 A4、邊界「無」或最小、縮放 100%。</p>
        )}
        <p className="mb-3 text-sm text-slate-500">QR code 只含編號後七碼（最簡、好掃），後七碼以 18 號字印在 QR 下方、文字 14 號，勾選財產後預覽於下方。</p>
        <input className={input} placeholder="搜尋編號、名稱或位置" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="my-3 flex flex-wrap gap-2">
          <button className={btnGhost} onClick={() => setSelected(new Set(filtered.map((a) => a.id)))}>全選目前清單（{filtered.length}）</button>
          <button className={btnGhost} onClick={() => setSelected(new Set())}>清除勾選</button>
          <button className={btn} disabled={chosen.length === 0} onClick={printLabels}>直接列印至 A42（40×30，已選 {chosen.length} 張）</button>
          {mode === 'a42' && (
            <button className={btnGhost} disabled={chosen.length === 0 || exporting} onClick={() => void exportPngs()}>
              {exporting ? '匯出中…' : `匯出 PNG 供 Labelife（${chosen.length} 張）`}
            </button>
          )}
        </div>
        <ul className="mb-4 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
          {filtered.map((a) => (
            <li key={a.id}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-slate-50">
                <input type="checkbox" className="h-5 w-5" checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
                <span className="font-mono font-bold text-blue-700">{a.assetNumber}</span>
                <span className="min-w-0 flex-1 truncate">{a.itemName}</span>
                <span className="truncate text-sm text-slate-500">{a.originalLocation}</span>
              </label>
            </li>
          ))}
          {filtered.length === 0 && <li className="px-3 py-4 text-slate-500">查無財產（請先於資料管理匯入清冊）。</li>}
        </ul>
      </div>
      <div className={mode === 'a42' ? 'label-sheet label-sheet--a42' : 'label-sheet'} aria-label="標籤預覽">
        {chosen.map((a) => mode === 'a42' ? (
          <div className="label-a42" key={a.id} style={{ width: `${size.w}mm`, height: `${size.h}mm` }}>
            {labelPngs[a.id] ? <img alt={`${a.itemName} ${a.assetNumber}`} src={labelPngs[a.id]} style={{ width: `${size.w}mm`, height: `${size.h}mm`, display: 'block' }} /> : <span>產生標籤圖…</span>}
          </div>
        ) : (
          <div className="label-3x7" key={a.id}>
            <div className="label-3x7__qrcol">
              <div className="label-3x7__qr" dangerouslySetInnerHTML={{ __html: qrSvgs[a.id] ?? '' }} />
              <div className="label-3x7__number">{a.assetNumber.slice(-7)}</div>
            </div>
            <div className="label-3x7__meta">
              <div className="label-3x7__school">日南國小</div>
              <div className="label-3x7__name">{a.itemName}</div>
              <div className="label-3x7__loc">{a.originalLocation}</div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function DatabasePage({ years, assets, transfers, currentYearId }: { years: InventoryYear[]; assets: Asset[]; transfers: Transfer[]; currentYearId: string }) {
  const [data, setData] = useState<Record<string, { records: InventoryRecord[]; unknown: UnknownAsset[] }>>({});
  const [openId, setOpenId] = useState<string>('');
  useEffect(() => {
    void (async () => {
      const out: Record<string, { records: InventoryRecord[]; unknown: UnknownAsset[] }> = {};
      const excluded = excludedAssetIds(transfers);
      for (const y of years) {
        const [records, unknown] = await Promise.all([store.listRecords(y.id), store.listUnknown(y.id)]);
        out[y.id] = { records: records.filter((r) => !excluded.has(r.assetId)), unknown };
      }
      setData(out);
    })();
  }, [years, transfers]);
  return (
    <div className="space-y-5">
      <section className={card}>
        <h2 className="text-xl font-bold">年度資料庫（後台）</h2>
        <p className="mt-2 text-sm text-slate-600">
          每建立一個新年度，系統會自動生成該年度專屬的資料庫，最終盤點結果都保存在裡面，與其他年度互不干擾。資料存在本裝置瀏覽器，請定期下載各年度備份。
        </p>
      </section>
      {years.length === 0 && <section className={card}><p className="text-slate-500">尚未建立年度。到「年度設定」建立新年度後，這裡會自動出現該年度資料庫。</p></section>}
      {years.map((y) => {
        const d = data[y.id] ?? { records: [], unknown: [] };
        const found = d.records.filter((r) => r.status === 'found').length;
        const missing = d.records.filter((r) => r.status === 'missing').length;
        const lists = buildYearLists(assets, d.records, d.unknown);
        const recByAsset = new Map(d.records.map((r) => [r.assetId, r]));
        return (
          <section key={y.id} className={card}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold">{y.yearName} 資料庫</h3>
              {y.id === currentYearId && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">目前年度</span>}
              <span className="text-sm text-slate-500">建立於 {y.createdAt.slice(0, 10)}</span>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              清冊 {assets.length} 筆｜已盤點 {d.records.length} 筆（存在 {found}、未找到 {missing}）｜尚未盤點 {assets.length - d.records.length} 筆｜不明財產 {d.unknown.length} 筆
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button className={btnGhost} onClick={() => setOpenId(openId === y.id ? '' : y.id)}>
                {openId === y.id ? '收起最終盤點結果' : '查看最終盤點結果'}
              </button>
              <button className={btnGhost} onClick={() => downloadWorkbook(buildYearWorkbook(y.yearName, lists), `${y.yearName}_學校財產盤點清冊.xlsx`)}>
                匯出該年度 Excel
              </button>
              <button className={btnGhost} onClick={() => downloadText(JSON.stringify({ year: y, assets, records: d.records, unknownAssets: d.unknown, exportedAt: new Date().toISOString() }, null, 2), `${y.yearName}_年度資料庫備份.json`)}>
                下載該年度 JSON 備份
              </button>
            </div>
            {openId === y.id && (
              <div className="mt-4">
                <Table head={['財產編號', '內容物名稱', '盤點結果', '新存放位置', '盤點時間']}
                  rows={assets.map((a) => {
                    const r = recByAsset.get(a.id);
                    return [a.assetNumber, a.itemName,
                      r ? (r.status === 'found' ? '存在' : '未找到') : '尚未盤點',
                      r?.newLocation ? `${r.newLocation}（${LOCATION_LABELS[r.newLocation]}）` : '',
                      r ? r.updatedAt.slice(0, 16).replace('T', ' ') : ''];
                  })} />
                {d.unknown.length > 0 && (
                  <>
                    <h4 className="mb-2 mt-4 font-bold">不明財產（{d.unknown.length} 筆）</h4>
                    <Table head={['後七碼', '內容物名稱', '狀態', '新存放位置']}
                      rows={d.unknown.map((u) => [u.scannedSuffix, u.itemName, u.status === 'found' ? '存在' : '未找到',
                        u.newLocation ? `${u.newLocation}（${LOCATION_LABELS[u.newLocation]}）` : ''])} />
                  </>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ResultsPage({ year, lists }: { year?: InventoryYear; lists: ReturnType<typeof buildYearLists> }) {
  const [tab, setTab] = useState<LocationCode>('A');
  if (!year) return <section className={card}><p>請先建立並選擇盤點年度。</p></section>;
  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-bold">盤點成果（{year.yearName}）</h2>
          <button className={`${btn} w-full sm:ml-auto sm:w-auto`}
            onClick={() => downloadWorkbook(buildYearWorkbook(year.yearName, lists), `${year.yearName}_學校財產盤點清冊.xlsx`)}>
            匯出完整 Excel（10 張工作表）
          </button>
        </div>
      </section>
      <StatsGrid lists={lists} />
      <section className={card}>
        <div className="mb-4 flex flex-wrap gap-1">
          {LOCATIONS.map((l) => (
            <button key={l} onClick={() => setTab(l)}
              className={`min-h-12 rounded-full border-2 px-4 py-2 font-bold ${tab === l ? 'border-blue-700 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'}`}>
              {l}（{LOCATION_LABELS[l]}）清冊（{lists.byLocation[l].length}）
            </button>
          ))}
        </div>
        <Table head={['財產編號', '內容物名稱', '使用期限']}
          rows={lists.byLocation[tab].map((a) => [a.assetNumber, a.itemName, a.useUntil])} />
        <button className={`${btnGhost} mt-4`}
          onClick={() => downloadWorkbook(buildLocationWorkbook(year.yearName, tab, lists.byLocation[tab]), `${year.yearName}_${tab}區清冊.xlsx`)}>
          單獨匯出 {tab} 區清冊
        </button>
      </section>
    </div>
  );
}

function UnknownPage(props: {
  year?: InventoryYear;
  unknown: UnknownAsset[];
  onChanged: (msg: string) => Promise<void>;
}) {
  if (!props.year) return <section className={card}><p>請先建立並選擇盤點年度。</p></section>;
  return (
    <section className={props.unknown.length > 0 ? cardWarn : card}>
      <h2 className="mb-3 text-xl font-extrabold text-amber-800">⚠ 不明財產清冊（{props.unknown.length} 筆）</h2>
      <p className="mb-3 text-sm text-slate-500">不在個人保管清冊內的財產，不納入盤點完成率。</p>
      {props.unknown.length === 0 ? <p className="text-slate-500">目前沒有資料。</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-slate-500">
              {['後七碼', '內容物名稱', '目前存放位置', '是否存在', '備註', '登記日期', '操作'].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">{h}</th>))}
            </tr></thead>
            <tbody>
              {props.unknown.map((u) => (
                <tr key={u.id} className="border-b border-slate-100">
                  <td className="px-3 py-2">{u.scannedSuffix}</td>
                  <td className="px-3 py-2">{u.itemName}</td>
                  <td className="px-3 py-2">{u.newLocation ?? ''}</td>
                  <td className="px-3 py-2">{u.status === 'found'
                    ? <span className="rounded-full bg-green-100 px-2.5 py-1 font-bold text-green-800">✓ 存在</span>
                    : <span className="rounded-full bg-red-600 px-2.5 py-1 font-bold text-white">✕ 未找到</span>}</td>
                  <td className="px-3 py-2">{u.note}</td>
                  <td className="px-3 py-2">{u.inventoriedAt.slice(0, 10)}</td>
                  <td className="px-3 py-2">
                    <button className="min-h-11 px-3 font-medium text-red-600 hover:underline"
                      onClick={async () => {
                        if (window.confirm(`確定刪除不明財產 ${u.scannedSuffix}？`)) {
                          await store.deleteUnknown(u.id);
                          await props.onChanged('已刪除不明財產登記。');
                        }
                      }}>刪除</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function DataPage(props: {
  assets: Asset[];
  year?: InventoryYear;
  lists: ReturnType<typeof buildYearLists>;
  onChanged: (msg: string) => Promise<void>;
}) {
  const [parsed, setParsed] = useState<ParsedSheet | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  const [errors, setErrors] = useState<ImportError[]>([]);
  const [message, setMessage] = useState('');
  const [restoreSummary, setRestoreSummary] = useState('');
  const pendingBackup = useRef<unknown>(null);

  const importRows = useMemo(
    () => (parsed && mapping ? rowsToImport(parsed.rows, mapping) : []),
    [parsed, mapping],
  );
  const validation = useMemo(
    () => validateImportRows(importRows, new Set(props.assets.map((a) => a.assetNumber))),
    [importRows, props.assets],
  );

  const onFile = async (file: File) => {
    setMessage('');
    try {
      const sheet = parseSpreadsheet(await file.arrayBuffer());
      setParsed(sheet);
      setMapping(guessMapping(sheet.headers));
      setErrors([]);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '檔案讀取失敗');
    }
  };

  const doImport = async () => {
    const n = await store.importAssets(validation.valid);
    setErrors(validation.errors);
    setParsed(null);
    setMapping(null);
    await props.onChanged(`匯入完成：新增 ${n} 筆，錯誤/跳過 ${validation.errors.length} 筆。`);
  };

  const onBackupFile = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as unknown;
      const valid = store.validateBackup(data);
      pendingBackup.current = valid;
      setRestoreSummary(
        `備份內容：財產 ${valid.assets.length} 筆、年度 ${valid.inventoryYears.length} 個、盤點紀錄 ${valid.inventoryRecords.length} 筆、不明財產 ${valid.unknownAssets.length} 筆（匯出時間 ${valid.exportedAt}）。還原將覆蓋目前全部資料。`,
      );
    } catch (e) {
      pendingBackup.current = null;
      setRestoreSummary(e instanceof Error ? e.message : '備份檔案格式不正確。');
    }
  };

  return (
    <div className="space-y-5">
      <section className={card}>
        <h2 className="text-xl font-bold">匯入原始財產清冊</h2>
        <p className="mt-2 text-sm text-slate-600">
          支援學校財產盤點清冊 .xls（自動偵測標題列與欄位）、Excel .xlsx 與 CSV。財產編號以文字處理，保留前導零；重複編號不會重複匯入。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className={btnGhost} onClick={() => downloadWorkbook(buildTemplateWorkbook(), '財產清冊匯入範本.xlsx')}>
            下載空白 Excel 範本
          </button>
          <label className={`${btn} cursor-pointer`}>
            選擇匯入檔案
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
          </label>
        </div>
        {message && <p role="alert" className="mt-3 rounded-2xl border-[3px] border-red-600 bg-red-50 px-4 py-3 text-lg font-bold text-red-700">{message}</p>}

        {parsed && mapping && (
          <div className="mt-5 space-y-4">
            <h3 className="font-bold">欄位對應確認</h3>
            {parsed.detectedFormat && (
              <p className="rounded-lg bg-blue-50 px-4 py-2 text-sm text-blue-800">
                已自動偵測為「{parsed.detectedFormat}」格式（工作表：{parsed.sheetName}），欄位已自動對應，預覽為正規化後資料，確認無誤即可匯入。
              </p>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(Object.keys(FIELD_LABELS) as (keyof typeof FIELD_LABELS)[]).map((field) => (
                <div key={field}>
                  <label className="text-sm font-medium">{FIELD_LABELS[field]}</label>
                  <select className={`${input} mt-1`} value={mapping[field]}
                    onChange={(e) => setMapping({ ...mapping, [field]: Number(e.target.value) })}>
                    <option value={-1}>（無此欄位）</option>
                    {parsed.headers.map((h, i) => <option key={i} value={i}>{h || `第 ${i + 1} 欄`}</option>)}
                  </select>
                </div>
              ))}
            </div>
            <h3 className="font-bold">資料預覽（前 10 筆，共 {importRows.length} 筆）</h3>
            <Table head={['財產編號', '內容物名稱', '使用期限', '原存放位置']}
              rows={importRows.slice(0, 10).map((r) => [r.assetNumber, r.itemName, r.useUntil, r.originalLocation])} />
            <p className="text-sm">
              可匯入 <strong>{validation.valid.length}</strong> 筆；錯誤/跳過{' '}
              <strong>{validation.errors.length}</strong> 筆。
            </p>
            {validation.errors.length > 0 && (
              <Table head={['列', '財產編號', '錯誤原因']}
                rows={validation.errors.map((e) => [e.rowIndex, e.assetNumber, e.message])} />
            )}
            <div className="flex gap-2">
              <button className={btn} disabled={validation.valid.length === 0} onClick={() => void doImport()}>
                確認匯入 {validation.valid.length} 筆
              </button>
              <button className={btnGhost} onClick={() => { setParsed(null); setMapping(null); }}>取消</button>
            </div>
          </div>
        )}
        {errors.length > 0 && !parsed && (
          <div className="mt-4">
            <h3 className="font-bold">匯入錯誤清單</h3>
            <Table head={['列', '財產編號', '錯誤原因']}
              rows={errors.map((e) => [e.rowIndex, e.assetNumber, e.message])} />
          </div>
        )}
      </section>

      <section className={card}>
        <h2 className="text-xl font-bold">匯出與備份</h2>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className={btnGhost}
            onClick={() => downloadWorkbook(buildAssetsWorkbook(props.assets), '原始財產清冊.xlsx')}>
            匯出原始財產清冊 Excel（{props.assets.length} 筆）
          </button>
          {props.year && (
            <button className={btnGhost}
              onClick={() => downloadWorkbook(buildYearWorkbook(props.year!.yearName, props.lists), `${props.year!.yearName}_學校財產盤點清冊.xlsx`)}>
              匯出 {props.year.yearName} 盤點成果 Excel
            </button>
          )}
          <button className={btn}
            onClick={async () => {
              const backup = await store.exportBackup();
              downloadText(JSON.stringify(backup, null, 2), `財產盤點完整備份_${backup.exportedAt.slice(0, 10)}.json`);
            }}>
            下載完整 JSON 備份
          </button>
        </div>
      </section>

      <section className={card}>
        <h2 className="text-xl font-bold">還原備份</h2>
        <p className="mt-2 text-sm text-slate-600">選擇 JSON 備份檔，系統會先驗證格式並顯示摘要，確認後才覆蓋現有資料；還原失敗不會破壞現有資料。</p>
        <label className={`${btnGhost} mt-4 inline-block cursor-pointer`}>
          選擇備份 JSON
          <input type="file" accept=".json,application/json" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void onBackupFile(f); e.target.value = ''; }} />
        </label>
        {restoreSummary && <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-amber-800">{restoreSummary}</p>}
        {restoreSummary.startsWith('備份內容') && (
          <button className="mt-3 rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700"
            onClick={async () => {
              if (!window.confirm('確定還原？目前全部資料將被備份內容覆蓋。')) return;
              try {
                await store.restoreBackup(pendingBackup.current as never);
                setRestoreSummary('');
                await props.onChanged('備份還原完成。');
              } catch (e) {
                setRestoreSummary(e instanceof Error ? e.message : '還原失敗，現有資料未受影響。');
              }
            }}>
            確認還原（覆蓋現有資料）
          </button>
        )}
      </section>
    </div>
  );
}

function YearsPage(props: {
  years: InventoryYear[];
  currentId: string;
  onChanged: (msg: string, yearId?: string) => Promise<void>;
  onSwitchYear: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [resetTarget, setResetTarget] = useState<InventoryYear | null>(null);
  const [resetCounts, setResetCounts] = useState<{ records: number; unknown: number } | null>(null);
  const [confirmName, setConfirmName] = useState('');

  const create = async () => {
    try {
      const y = await store.createYear(name);
      setName('');
      setError('');
      await props.onChanged(`已建立年度「${y.yearName}」。`, y.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : '建立失敗');
    }
  };

  const openReset = async (y: InventoryYear) => {
    setResetTarget(y);
    setConfirmName('');
    setResetCounts(await store.countYearRecords(y.id));
  };

  const doReset = async () => {
    if (!resetTarget || confirmName !== resetTarget.yearName) return;
    const r = await store.resetYear(resetTarget.id);
    const targetName = resetTarget.yearName;
    const targetId = resetTarget.id;
    setResetTarget(null);
    await props.onChanged(
      `已重置「${targetName}」：刪除盤點紀錄 ${r.records} 筆、不明財產 ${r.unknown} 筆；原始清冊與其他年度未受影響。`,
      targetId,
    );
  };

  return (
    <div className="space-y-5">
      <section className={card}>
        <h2 className="text-xl font-bold">建立盤點年度</h2>
        <div className="mt-4 flex gap-2">
          <input className={input} placeholder="例如 115 學年度" value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void create(); }} />
          <button className={`${btn} shrink-0`} onClick={() => void create()}>建立新年度</button>
        </div>
        {error && <p role="alert" className="mt-3 rounded-2xl border-[3px] border-red-600 bg-red-50 px-4 py-3 text-lg font-bold text-red-700">{error}</p>}
      </section>

      <section className={card}>
        <h2 className="mb-3 text-xl font-bold">年度列表</h2>
        {props.years.length === 0 ? <p className="text-slate-500">尚未建立年度。</p> : (
          <ul className="divide-y divide-slate-100">
            {props.years.map((y) => (
              <li key={y.id} className="flex flex-wrap items-center gap-2 py-3">
                <span className="font-medium">{y.yearName}</span>
                {y.id === props.currentId && <span className="rounded bg-blue-100 px-2 py-0.5 text-xs text-blue-700">目前年度</span>}
                <span className="ml-auto flex gap-2">
                  <button className={btnGhost} onClick={() => props.onSwitchYear(y.id)}>切換</button>
                  <button className="rounded-lg border border-red-300 bg-white px-4 py-2 font-medium text-red-600 hover:bg-red-50"
                    onClick={() => void openReset(y)}>重置本年度盤點</button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {resetTarget && (
        <section className="rounded-xl border-2 border-red-300 bg-red-50 p-5">
          <h3 className="text-lg font-bold text-red-800">重置「{resetTarget.yearName}」盤點資料</h3>
          <p className="mt-2 text-red-700">
            本年度目前有盤點紀錄 {resetCounts?.records ?? '…'} 筆、不明財產 {resetCounts?.unknown ?? '…'} 筆。
            重置只刪除該年度的盤點紀錄與不明財產，保留原始財產清冊與其他年度資料。
          </p>
          <p className="mt-2 font-medium text-red-800">建議先到「資料管理」下載完整 JSON 備份，再執行重置。</p>
          <label className="mt-4 block font-medium">
            請輸入年度名稱「{resetTarget.yearName}」再次確認
            <input className={`${input} mt-1`} value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
          </label>
          <div className="mt-4 flex gap-2">
            <button className="rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-700 disabled:opacity-50"
              disabled={confirmName !== resetTarget.yearName} onClick={() => void doReset()}>
              確認重置
            </button>
            <button className={btnGhost} onClick={() => setResetTarget(null)}>取消</button>
          </div>
        </section>
      )}
    </div>
  );
}
