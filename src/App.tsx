import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LOCATIONS,
  type Asset,
  type ImportError,
  type InventoryRecord,
  type InventoryYear,
  type LocationCode,
  type UnknownAsset,
} from './types';
import { buildYearLists, validateImportRows, validateSuffixInput } from './services/core';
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

type Page = 'home' | 'inventory' | 'results' | 'unknown' | 'pending' | 'missing' | 'data' | 'years';
const NAV: { id: Page; label: string }[] = [
  { id: 'home', label: '系統首頁' },
  { id: 'inventory', label: '財產盤點' },
  { id: 'results', label: '盤點成果' },
  { id: 'unknown', label: '不明財產' },
  { id: 'pending', label: '尚未盤點' },
  { id: 'missing', label: '未找到財產' },
  { id: 'data', label: '資料管理' },
  { id: 'years', label: '年度設定' },
];

const btn = 'rounded-lg bg-blue-600 px-4 py-2 font-medium text-white hover:bg-blue-700 disabled:opacity-50';
const btnGhost = 'rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-blue-500 focus:outline-none';
const card = 'rounded-xl border border-slate-200 bg-white p-5 shadow-sm';

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  if (rows.length === 0) return <p className="py-4 text-slate-500">目前沒有資料。</p>;
  return (
    <div className="overflow-x-auto">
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
  );
}

export default function App() {
  const [page, setPage] = useState<Page>('home');
  const [years, setYears] = useState<InventoryYear[]>([]);
  const [yearId, setYearId] = useState<string>('');
  const [assets, setAssets] = useState<Asset[]>([]);
  const [records, setRecords] = useState<InventoryRecord[]>([]);
  const [unknown, setUnknown] = useState<UnknownAsset[]>([]);
  const [notice, setNotice] = useState('');

  const year = years.find((y) => y.id === yearId);
  const lists = useMemo(() => buildYearLists(assets, records, unknown), [assets, records, unknown]);

  const refresh = useCallback(async (keepYearId?: string) => {
    const [ys, as] = await Promise.all([store.listYears(), store.listAssets()]);
    setYears(ys);
    setAssets(as);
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
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <h1 className="text-lg font-bold">學校財產年度盤點管理系統</h1>
          <div className="ml-auto flex items-center gap-2">
            <label htmlFor="year-select" className="text-sm text-slate-500">盤點年度</label>
            <select
              id="year-select"
              className="rounded-lg border border-slate-300 px-3 py-2"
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
        <nav className="mx-auto flex max-w-6xl flex-wrap gap-1 px-4 pb-3">
          {NAV.map((n) => (
            <button
              key={n.id}
              onClick={() => setPage(n.id)}
              className={`rounded-lg px-3 py-2 text-sm font-medium ${
                page === n.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {n.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6">
        {notice && (
          <div role="status" className="mb-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-green-800">
            {notice}
          </div>
        )}
        {page === 'home' && (
          <HomePage years={years} year={year} lists={lists} assetCount={assets.length}
            onGo={setPage} onSwitchYear={(id) => void switchYear(id)} />
        )}
        {page === 'inventory' && (
          <InventoryPage key={yearId} year={year} lists={lists} onSaved={async (m) => { flash(m); await refresh(yearId); }} />
        )}
        {page === 'results' && <ResultsPage year={year} lists={lists} />}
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
          <section className={card}>
            <h2 className="mb-3 text-xl font-bold">已盤點但未找到清冊（{lists.missing.length} 筆）</h2>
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
      <footer className="mx-auto max-w-6xl px-4 pb-8 text-xs text-slate-400">
        資料保存在本裝置瀏覽器的 IndexedDB，請定期於「資料管理」備份 JSON。
      </footer>
    </div>
  );
}

function StatsGrid({ lists }: { lists: ReturnType<typeof buildYearLists> }) {
  const s = lists.stats;
  const items: [string, string][] = [
    ['原始財產總數', String(s.total)],
    ['已找到', String(s.found)],
    ['已盤點但未找到', String(s.missing)],
    ['尚未盤點', String(s.notInventoried)],
    ['不明財產', String(s.unknown)],
    ['盤點完成率', s.total === 0 ? '—' : `${(s.completionRate * 100).toFixed(1)}%`],
    ...LOCATIONS.map((l) => [`${l} 區`, String(s.byLocation[l])] as [string, string]),
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 text-center shadow-sm">
          <div className="text-2xl font-bold">{value}</div>
          <div className="mt-1 text-sm text-slate-500">{label}</div>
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
        <h2 className="text-xl font-bold">系統首頁</h2>
        <p className="mt-2 text-slate-600">
          原始財產清冊目前共 {props.assetCount} 筆
          {props.year ? `；目前年度「${props.year.yearName}」進度如下。` : '；請先到「年度設定」建立盤點年度。'}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className={btn} onClick={() => props.onGo('inventory')}>開始財產盤點</button>
          <button className={btnGhost} onClick={() => props.onGo('data')}>匯入財產清冊</button>
          <button className={btnGhost} onClick={() => props.onGo('years')}>年度設定</button>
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

  useEffect(() => { inputRef.current?.focus(); }, []);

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

  const search = async () => {
    setError('');
    // Reset per-item form state so a previous item's choices never carry over.
    setLocation(''); setExists(true);
    setUName(''); setULocation(''); setUExists(true); setUNote(''); setUExisting(undefined);
    const v = validateSuffixInput(suffix);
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
      await props.onSaved(`已登記不明財產：後六碼 ${notFoundSuffix}`);
      resetForm();
    } catch (e) {
      setError(e instanceof Error ? e.message : '儲存失敗');
    }
  };

  return (
    <div className="space-y-5">
      <section className={card}>
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className="text-xl font-bold">財產盤點</h2>
          <span className="text-sm text-slate-500">
            {year.yearName}｜已盤點 {s.found + s.missing} / {s.total}（完成率 {(s.completionRate * 100).toFixed(1)}%）
          </span>
        </div>
        <label htmlFor="suffix-input" className="mt-4 block font-medium">請輸入財產編號後六碼</label>
        <div className="mt-2 flex gap-2">
          <input
            id="suffix-input"
            ref={inputRef}
            className="w-full rounded-lg border-2 border-slate-300 px-4 py-3 text-2xl tracking-widest focus:border-blue-500 focus:outline-none"
            inputMode="numeric"
            maxLength={6}
            placeholder="例如 001234"
            value={suffix}
            onChange={(e) => setSuffix(e.target.value.replace(/[^\d]/g, ''))}
            onKeyDown={(e) => { if (e.key === 'Enter') void search(); }}
          />
          <button className={`${btn} shrink-0 px-6 text-lg`} onClick={() => void search()}>查詢</button>
        </div>
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-4 py-2 text-red-700">{error}</p>}
      </section>

      {matches !== null && matches.length > 1 && !selected && (
        <section className={card}>
          <h3 className="font-bold">有多筆財產後六碼相同，請確認正確項目：</h3>
          <ul className="mt-3 space-y-2">
            {matches.map((a) => (
              <li key={a.id}>
                <button className={`${btnGhost} w-full text-left`} onClick={() => setSelected(a)}>
                  {a.assetNumber}｜{a.itemName}｜原存放位置：{a.originalLocation || '（未填）'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {selected && (
        <section className={card}>
          <h3 className="font-bold">財產資料</h3>
          <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div><dt className="text-sm text-slate-500">完整財產編號</dt><dd className="text-lg font-medium">{selected.assetNumber}</dd></div>
            <div><dt className="text-sm text-slate-500">內容物名稱</dt><dd className="text-lg font-medium">{selected.itemName}</dd></div>
            <div><dt className="text-sm text-slate-500">使用期限</dt><dd>{selected.useUntil || '（未填）'}</dd></div>
            <div><dt className="text-sm text-slate-500">原存放位置</dt><dd>{selected.originalLocation || '（未填）'}</dd></div>
          </dl>
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="new-location" className="font-medium">目前實際存放位置</label>
              <select id="new-location" className={`${input} mt-1`} value={location}
                onChange={(e) => setLocation(e.target.value as LocationCode | '')} disabled={!exists}>
                <option value="">請選擇 A～F</option>
                {LOCATIONS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-lg">
              <input type="checkbox" className="h-5 w-5" checked={exists}
                onChange={(e) => setExists(e.target.checked)} />
              財產是否存在
            </label>
          </div>
          {!exists && <p className="mt-2 text-sm text-slate-500">未勾選表示未找到財產，將記錄為「已盤點但未找到」，不需選擇位置。</p>}
          <button className={`${btn} mt-5 px-6 py-3 text-lg`} onClick={() => void save()}>儲存本次盤點</button>
        </section>
      )}

      {notFoundSuffix && (
        <section className={card}>
          <p className="rounded-lg bg-amber-50 px-4 py-3 font-medium text-amber-800">
            此財產編號不在目前個人保管清冊內，已列入不明財產登記。
          </p>
          {uExisting && (
            <p className="mt-3 text-sm text-slate-600">
              此後六碼（{notFoundSuffix}）本年度已登記過，儲存將更新原有紀錄，不會重複新增。
            </p>
          )}
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="font-medium">輸入編號後六碼</label>
              <input className={`${input} mt-1`} value={notFoundSuffix} readOnly />
            </div>
            <div>
              <label htmlFor="u-name" className="font-medium">內容物名稱（手動填寫）</label>
              <input id="u-name" className={`${input} mt-1`} value={uName} onChange={(e) => setUName(e.target.value)} />
            </div>
            <div>
              <label htmlFor="u-location" className="font-medium">目前存放位置</label>
              <select id="u-location" className={`${input} mt-1`} value={uLocation}
                onChange={(e) => setULocation(e.target.value as LocationCode | '')} disabled={!uExists}>
                <option value="">請選擇 A～F</option>
                {LOCATIONS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <label className="flex items-center gap-2 self-end pb-2">
              <input type="checkbox" className="h-5 w-5" checked={uExists}
                onChange={(e) => setUExists(e.target.checked)} />
              財產是否存在
            </label>
            <div className="sm:col-span-2">
              <label htmlFor="u-note" className="font-medium">備註（選填）</label>
              <input id="u-note" className={`${input} mt-1`} value={uNote} onChange={(e) => setUNote(e.target.value)} />
            </div>
          </div>
          <button className={`${btn} mt-5 px-6 py-3`} onClick={() => void saveUnknown()}>
            {uExisting ? '更新不明財產登記' : '儲存不明財產登記'}
          </button>
        </section>
      )}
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
          <button className={`${btn} ml-auto`}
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
              className={`rounded-lg px-4 py-2 font-medium ${tab === l ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
              {l} 區清冊（{lists.byLocation[l].length}）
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
    <section className={card}>
      <h2 className="mb-3 text-xl font-bold">不明財產清冊（{props.unknown.length} 筆）</h2>
      <p className="mb-3 text-sm text-slate-500">不在個人保管清冊內的財產，不納入盤點完成率。</p>
      {props.unknown.length === 0 ? <p className="text-slate-500">目前沒有資料。</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-slate-500">
              {['後六碼', '內容物名稱', '目前存放位置', '是否存在', '備註', '登記日期', '操作'].map((h) => (
                <th key={h} className="px-3 py-2 font-medium">{h}</th>))}
            </tr></thead>
            <tbody>
              {props.unknown.map((u) => (
                <tr key={u.id} className="border-b border-slate-100">
                  <td className="px-3 py-2">{u.scannedSuffix}</td>
                  <td className="px-3 py-2">{u.itemName}</td>
                  <td className="px-3 py-2">{u.newLocation ?? ''}</td>
                  <td className="px-3 py-2">{u.status === 'found' ? '存在' : '未找到'}</td>
                  <td className="px-3 py-2">{u.note}</td>
                  <td className="px-3 py-2">{u.inventoriedAt.slice(0, 10)}</td>
                  <td className="px-3 py-2">
                    <button className="text-red-600 hover:underline"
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
          支援 Excel .xlsx 與 CSV。欄位：財產編號、內容物名稱、使用期限、原存放位置。財產編號以文字處理，保留前導零；重複編號不會重複匯入。
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className={btnGhost} onClick={() => downloadWorkbook(buildTemplateWorkbook(), '財產清冊匯入範本.xlsx')}>
            下載空白 Excel 範本
          </button>
          <label className={`${btn} cursor-pointer`}>
            選擇匯入檔案
            <input type="file" accept=".xlsx,.csv" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
          </label>
        </div>
        {message && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-4 py-2 text-red-700">{message}</p>}

        {parsed && mapping && (
          <div className="mt-5 space-y-4">
            <h3 className="font-bold">欄位對應確認</h3>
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
        {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-4 py-2 text-red-700">{error}</p>}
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
