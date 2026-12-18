# 資料庫設計 — IndexedDB

## 1. 概覽

- 資料庫：瀏覽器 IndexedDB，透過 `idb` 套件存取。
- 資料庫名稱：`school-property-inventory`（建議）；版本自 `1` 起，schema 變更時遞增並撰寫 migration。
- 共四個 object store：`assets`、`inventoryYears`、`inventoryRecords`、`unknownAssets`。
- 設計原則：**原始資料與盤點資料分離**——`assets` 為匯入的財產清冊（全域共用、不分年度），盤點結果存於 `inventoryRecords` 與 `unknownAssets` 並隸屬年度（`inventoryYears`）。
- 所有時間欄位存 ISO 8601 字串（例如 `2026-12-18T07:31:09.000Z`），顯示時再格式化為本地時間。
- 所有主鍵 `id` 為字串（建議 `crypto.randomUUID()`），不使用 auto-increment，利於備份還原與未來雲端同步。

## 2. Store Schema

### 2.1 `assets` — 財產清冊（原始資料）

| 欄位 | 型別 | 說明 |
|---|---|---|
| `id` | string | 主鍵，UUID。 |
| `assetNumber` | string | 完整財產編號，字串保存、保留前導零；全域唯一。 |
| `suffix` | string | 後七碼，由 `assetNumber` 最後七碼衍生，匯入時計算存入。 |
| `itemName` | string | 品名。 |
| `useUntil` | string | 使用期限，文字原樣保存，不解析日期；可為空字串。 |
| `originalLocation` | string | 原存放地點（清冊原值，自由文字）；可為空字串。 |
| `createdAt` | string | 建立時間（ISO 8601）。 |
| `updatedAt` | string | 最後更新時間（ISO 8601）。 |

索引：

- `by-assetNumber`：`assetNumber`，**unique**。
- `by-suffix`：`suffix`，非 unique（多筆同後七碼為正常情境，盤點查詢的主要索引）。

### 2.2 `inventoryYears` — 盤點年度

| 欄位 | 型別 | 說明 |
|---|---|---|
| `id` | string | 主鍵，UUID。 |
| `yearName` | string | 年度名稱（例如「115 年度」）；唯一。 |
| `createdAt` | string | 建立時間（ISO 8601）。 |

索引：

- `by-yearName`：`yearName`，**unique**。

### 2.3 `inventoryRecords` — 盤點紀錄

| 欄位 | 型別 | 說明 |
|---|---|---|
| `id` | string | 主鍵，UUID。 |
| `inventoryYearId` | string | 所屬年度，參照 `inventoryYears.id`。 |
| `assetId` | string | 所盤點財產，參照 `assets.id`。 |
| `status` | `'found' \| 'missing'` | 是否存在：存在／未找到。 |
| `newLocation` | `'A' \| 'B' \| 'C' \| 'D' \| 'E' \| 'F'` | 新存放地點代碼（未找到時代表原應存放／最後已知地點）。 |
| `inventoriedAt` | string | 盤點時間（首次盤點時間，ISO 8601）。 |
| `updatedAt` | string | 最後更新時間（再次盤點更新時刷新，ISO 8601）。 |

索引：

- `by-year-asset`：複合鍵 `[inventoryYearId, assetId]`，**unique**（同年度一財產一筆）。
- `by-year`：`inventoryYearId`，非 unique（撈取某年度全部紀錄、重置年度、後台統計）。
- `by-asset`：`assetId`，非 unique（查詢某財產各年度紀錄；清冊取代匯入時檢查影響）。

### 2.4 `unknownAssets` — 不明財產

| 欄位 | 型別 | 說明 |
|---|---|---|
| `id` | string | 主鍵，UUID。 |
| `inventoryYearId` | string | 所屬年度，參照 `inventoryYears.id`。 |
| `scannedSuffix` | string | 現場掃描／輸入的後七碼，字串保存、保留前導零。 |
| `itemName` | string | 品名（現場辨識填寫）。 |
| `newLocation` | `'A' \| 'B' \| 'C' \| 'D' \| 'E' \| 'F'` | 新存放地點代碼。 |
| `status` | `'found' \| 'missing'` | 狀態：存在／未找到。 |
| `note` | string | 備註；可為空字串。 |
| `inventoriedAt` | string | 登錄時間（首次登錄，ISO 8601）。 |
| `updatedAt` | string | 最後更新時間（ISO 8601）。 |

索引：

- `by-year-suffix`：複合鍵 `[inventoryYearId, scannedSuffix]`，**unique**（不明財產以年度＋後七碼為唯一鍵）。
- `by-year`：`inventoryYearId`，非 unique。

## 3. 唯一性與完整性原則

1. **唯一性由索引保證，不只靠 UI**：`assetNumber`、`yearName`、`[inventoryYearId, assetId]`、`[inventoryYearId, scannedSuffix]` 皆為 unique 索引；寫入前先查詢既有紀錄，存在則更新（upsert），避免 unique 衝突錯誤直接暴露給使用者。
2. **編號全程字串**：`assetNumber`、`suffix`、`scannedSuffix` 不得轉 number；排序與比對用字串語意，保留前導零。
3. **參照完整性由應用層維護**（IndexedDB 無 foreign key）：
   - 新增盤點紀錄前確認年度與財產存在。
   - 清冊「取代」匯入會使既有 `inventoryRecords.assetId` 指向不存在的財產：操作前警告使用者；統計計算時，指向不存在財產的紀錄不計入（或於取代時一併清除並告知筆數，實作擇一並寫入需求文件，不得靜默造成統計恆等式破裂）。
   - 重置年度只刪該年度 `inventoryRecords` 與 `unknownAssets`，以 `by-year` 索引在單一 transaction 內完成。
4. **原始資料不可變**：盤點流程只寫 `inventoryRecords`／`unknownAssets`，不更新 `assets` 任何欄位（`assets.updatedAt` 僅於匯入新增／取代時變動）。
5. **統計恆等式**：`assets 總數 = 該年度 found 數 + missing 數 + 尚未盤點數`，其中尚未盤點 = 清冊中無該年度紀錄者；`unknownAssets` 不計入。
6. **批次操作用 transaction**：匯入、重置、JSON 還原皆在單一 transaction 內完成，全有或全無；還原失敗保留原資料。
7. **時間欄位**：`createdAt`／`inventoriedAt` 建立後不變；任何更新刷新 `updatedAt`。

## 4. 查詢模式對照

| 情境 | 作法 |
|---|---|
| 後七碼查詢 | `assets` 以 `by-suffix` 索引查詢，回傳全部同後七碼財產。 |
| 判斷某財產該年度是否已盤點 | `inventoryRecords` 以 `by-year-asset` 複合鍵查詢。 |
| 後台統計／清單 | 撈 `assets` 全部＋該年度 `inventoryRecords`（`by-year`）＋該年度 `unknownAssets`（`by-year`），於記憶體計算分組與恆等式。 |
| 重置年度 | 以 `by-year` 索引刪除該年度 `inventoryRecords` 與 `unknownAssets`。 |
| 匯入重複檢查 | 以 `by-assetNumber` 索引逐筆查詢。 |
| 不明財產 upsert | 以 `by-year-suffix` 複合鍵查詢，存在則更新。 |

## 5. JSON 備份格式（與 schema 對應）

```json
{
  "format": "school-property-inventory-backup",
  "version": 1,
  "exportedAt": "2026-12-18T07:31:09.000Z",
  "data": {
    "assets": [],
    "inventoryYears": [],
    "inventoryRecords": [],
    "unknownAssets": []
  }
}
```

- 還原時驗證 `format` 與 `version`，並逐筆驗證必要欄位與型別；不符即拒絕，不寫入。
- 還原保留原 `id` 與時間欄位，使參照關係完整重建。

## 6. 版本與 Migration

- DB 版本與備份 `version` 同步管理；新增 store／索引／欄位時遞增版本，在 `upgrade` 回呼中依舊版本逐段遷移，並補測試（以舊版資料開啟新版程式）。
- 欄位只增不刪、語意不改；必須刪除或改名時，以新欄位＋遷移複寫處理，並更新本文件與需求文件。

## 7. 未來雲端擴充（預留原則，本期不實作）

若未來需要多人／多裝置同步，現有設計的預留點：

- **主鍵為 UUID 字串**：可直接作為雲端資料列主鍵，避免本機 auto-increment 的合併衝突。
- **每筆皆有 `createdAt`／`updatedAt`**：可支援 last-write-wins 或增量同步（以 `updatedAt` 為游標）。
- **唯一鍵已定義**（`assetNumber`、`[inventoryYearId, assetId]`、`[inventoryYearId, scannedSuffix]`）：可對應雲端資料庫 unique constraint，作為同步衝突的裁決依據。
- **原始與盤點分離**：清冊可由校方系統單向同步，盤點紀錄由裝置上傳，衝突面小。
- 擴充時需新增：使用者身分與權限、刪除墓碑（tombstone）或刪除紀錄表、同步狀態欄位（例如 `syncedAt`、裝置識別）、衝突解決策略；並重新評估資料安全（真實清冊上雲的授權與保管責任）。
- 在雲端功能正式核准前，不得先行加入任何網路傳送資料的程式碼。

## 後七碼變更與舊資料相容（2026-12-18）

- 財產查詢鍵由後六碼改為**後七碼**（登錄號完整七碼）。`suffix` 衍生改為 `assetNumber` 最後七位數字。
- 已匯入財產若存有舊六碼 suffix：查詢與清單載入時即時以完整編號重算七碼比對，並自動回寫修正 suffix，不需重新匯入或清資料。
- 不明財產舊紀錄的六碼 `scannedSuffix` 保留顯示；以七碼查詢時以末六碼對應到該紀錄，儲存時升級為七碼（同一筆更新，不新增）。舊備份的六碼不明財產亦可還原。
