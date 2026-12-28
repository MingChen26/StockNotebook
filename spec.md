# 股票筆記本 (Stock Notebook) - 產品與技術規格書

## 1. 專案概述 (Overview)

**股票筆記本** 是一款專為個人投資者設計的交易記錄與損益計算工具。使用者只需輸入股票買賣、配息及配股的時間與明細，系統即可自動計算包含手續費、證券交易稅及股利在內的真實投資收益（已實現損益、未實現損益及總報酬率）。

## 2. 核心功能需求 (Core Features)

### 2.1 交易記錄管理

* **新增/編輯/刪除交易紀錄**：支援四種主要交易類型：

  1. **買進 (Buy)**：記錄交易日期、股票代號/名稱、成交單價、成交股數、手續費（可自動估算或手動覆寫）、備註。

  2. **賣出 (Sell)**：記錄交易日期、股票代號/名稱、成交單價、成交股數、手續費、證券交易稅（可自動估算或手動覆寫）、備註。

  3. **現金股利 (Cash Dividend)**：記錄發放日期、股票代號/名稱、每股現金股利（或總現金股利）、匯費/二代健保補充保費、備註。

  4. **股票股利 (Stock Dividend)**：記錄除權/入帳日期、股票代號/名稱、每股股票股利（或獲得股數）、備註。

### 2.2 自動費用與稅金計算

* **手續費預設規則**（以台股為預設基準，支援使用者自訂費率與折數）：

  * 預設費率：$0.1425\%$

  * 支援設定券商折扣（例如：6折、2.8折）。

  * 支援設定最低手續費（預設 $20$ 元，零股可設定為 $1$ 元）。

  * 計算結果採無條件捨去至整數（或依券商規則設定）。

* **證券交易稅預設規則**（僅賣出時計算）：

  * 一般股票：$0.3\%$

  * ETF / 債券 ETF：$0.1\%$ / $0\%$

  * 支援使用者於單筆交易手動覆寫金額，以完全對齊券商對帳單。

### 2.3 損益與報酬率計算

* **持股成本計算方式**：預設採用 **移動平均法 (Moving Average Cost)**。

* **股利併入計算**：

  * **現金股利**：計入「累計已領股利」，並在計算總收益（含息損益）時加總。

  * **股票股利**：增加「目前持有股數」，不增加總投入本金，因此會**自動攤低每股平均成本**。

* **關鍵指標輸出**：

  * 總投入成本

  * 目前持有股數與平均成本

  * 剩餘市值（支援手動輸入現價，或後續串接 API）

  * **已實現損益**（價差損益，不含股利）

  * **未實現損益**（帳面價差損益）

  * **累計現金股利**（扣除匯費與二代健保後之淨額）

  * **總收益 (Total Return)** = 已實現損益 + 未實現損益 + 累計現金股利

  * **總報酬率 (ROI)** = $\frac{\text{總收益}}{\text{累計投入本金}} \times 100\%$

## 3. 計算公式定義 (Calculation Formulas)

### 3.1 單筆交易現金流

* **買進總支出 ($C_{buy}$)**：

  $$
  C_{buy} = (P_{buy} \times Q_{buy}) + Fee_{buy}
  $$

* **賣出淨收入 ($R_{sell}$)**：

  $$
  R_{sell} = (P_{sell} \times Q_{sell}) - Fee_{sell} - Tax_{sell}
  $$

* **現金股利淨收入 ($D_{cash}$)**：

  $$
  D_{cash} = Gross_{div} - Fee_{remit} - Tax_{nhi}
  $$

  *(註：$Fee_{remit}$ 為匯費，$Tax_{nhi}$ 為二代健保補充保費)*

### 3.2 移動平均成本更新邏輯

當交易依**日期先後順序**處理時：

1. **買進時**：

   * $\text{新總成本} = \text{舊總成本} + C_{buy}$

   * $\text{新總股數} = \text{舊總股數} + Q_{buy}$

   * $\text{每股平均成本} = \frac{\text{新總成本}}{\text{新總股數}}$

2. **獲得股票股利時**：

   * $\text{新總成本} = \text{舊總成本}$ *(本金不變)*

   * $\text{新總股數} = \text{舊總股數} + Q_{div}$

   * $\text{每股平均成本} = \frac{\text{新總成本}}{\text{新總股數}}$

3. **賣出時**：

   * $\text{賣出成本} = \text{每股平均成本} \times Q_{sell}$

   * $\text{單筆已實現損益} = R_{sell} - \text{賣出成本}$

   * $\text{新總成本} = \text{舊總成本} - \text{賣出成本}$

   * $\text{新總股數} = \text{舊總股數} - Q_{sell}$

## 4. 資料結構設計 (Data Schema)

### 4.1 交易紀錄 (`Transaction`)

```json
{
  "id": "uuid-string",
  "date": "2026-12-28",
  "symbol": "2330",
  "name": "台積電",
  "assetType": "STOCK", // STOCK | ETF
  "type": "BUY",        // BUY | SELL | CASH_DIVIDEND | STOCK_DIVIDEND
  "price": 1000,        // 買賣單價（股利交易可為 0）
  "shares": 1000,       // 買賣股數或配發股數（現金股利可為 0）
  "fee": 855,           // 手續費或匯費
  "tax": 0,             // 證交稅或二代健保補充保費
  "cashDividend": 0,    // 現金股利總額（稅費前）
  "note": "長期投資"
}
```

### 4.2 使用者偏好設定 (`Settings`)

```json
{
  "defaultFeeRate": 0.001425,
  "feeDiscount": 0.6,
  "minFee": 20,
  "stockTaxRate": 0.003,
  "etfTaxRate": 0.001
}
```

## 5. 介面與頁面規劃 (UI/UX Pages)

1. **總覽儀表板 (Dashboard)**

   * 顯示總資產市值、總投入成本、累計已領股利、總收益與總報酬率。

   * 持股分佈列表（可點擊進入單一股票明細）。

2. **新增/編輯交易表單 (Transaction Modal)**

   * 切換交易類型（買進 / 賣出 / 現金股利 / 股票股利）時，動態顯示對應欄位。

   * 輸入單價與股數後，即時自動試算手續費與證交稅，並允許手動修改。

3. **交易明細表 (History Ledger)**

   * 依日期排序顯示所有紀錄，支援依「股票代號」、「交易類型」與「年份」篩選。

   * 提供匯出/匯入 CSV 或 JSON 功能，方便使用者備份資料。

4. **參數設定頁 (Settings)**

   * 設定預設手續費折數、最低手續費與預設稅率。

## 6. 部署與雲端架構 (Deployment & Cloud Architecture)

本專案採用 **GitHub + Vercel + Google Cloud Console** 作為核心技術棧，並直接以使用者的 **Google Drive** 作為資料庫，兼顧零成本維運、自動化部署與高隱私性。

### 6.1 技術棧與分工

* **GitHub (程式碼託管 & CI/CD)**：

  * 託管專案原始碼。

  * 透過分支管理，推送至 `main` 分支時自動觸發部署流程。

* **Vercel (前端託管 & Serverless API)**：

  * 建議前端框架採用 **Next.js (App Router)** 或 **React (Vite)**。

  * 綁定 GitHub 儲存庫，自動建置與發布正式網址（亦支援 PR 預覽網址）。

  * 利用 Vercel Serverless Functions (`/api/*`) 處理 Google OAuth Token 交換與後端資料存取，避免機密金鑰暴露於前端。

* **Google Cloud Console (驗證與雲端儲存整合)**：

  * **身份驗證 (OAuth 2.0)**：建立網頁應用程式類型的 OAuth 用戶端 ID，讓使用者以 Google 帳號登入，確保個人投資資料隔離。

  * **資料儲存**：啟用 **Google Drive API**，直接將交易紀錄以 JSON 檔案形式讀寫至使用者的個人 Google 雲端硬碟（詳見 6.4）。

### 6.2 環境變數設定 (Environment Variables)

需於本地開發檔 (`.env.local`) 與 **Vercel 後台 (Project Settings > Environment Variables)** 設定以下變數：

```env
GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-client-secret
NEXTAUTH_URL=https://your-app.vercel.app
NEXTAUTH_SECRET=your-generated-random-secret
```

### 6.3 Google Cloud Console 設定要點

1. **啟用 API**：於「API 和服務 > 程式庫」中搜尋並啟用 **Google Drive API**。

2. **OAuth 同意畫面**：設定應用程式名稱、支援電子郵件、測試使用者（正式發布前需加入自己的 Google 帳號），並加入 Google Drive 對應的權限範圍 (Scopes)。

3. **已授權的 JavaScript 來源**：

   * `http://localhost:3000`

   * `https://your-app.vercel.app`

4. **已授權的重新導向 URI (Callback URL)**：

   * `http://localhost:3000/api/auth/callback/google`

   * `https://your-app.vercel.app/api/auth/callback/google`

### 6.4 資料庫方案：Google Drive API

本專案不另建資料庫伺服器，直接以使用者的 **Google Drive** 作為個人資料庫儲存空間。

* **儲存格式**：單一 JSON 檔案（例如 `stock_notebook_db.json`），內含所有股票交易紀錄、現金股利、股票股利與自訂設定（手續費折數等）。

* **儲存位置（二選一）**：

  * **隱藏應用程式空間 (`appDataFolder`)**（推薦）：資料夾僅本應用程式可存取，避免使用者誤刪或弄亂雲端硬碟。
    * 對應 OAuth Scope：`https://www.googleapis.com/auth/drive.appdata`

  * **可見專屬資料夾**：於使用者雲端硬碟根目錄建立 `股票筆記本_Data` 資料夾，方便使用者手動備份 JSON。
    * 對應 OAuth Scope：`https://www.googleapis.com/auth/drive.file`

* **同步與讀寫策略**：

  1. **讀取**：使用者登入後，由 Vercel Serverless API（或前端攜帶 Access Token）呼叫 Google Drive API 搜尋並下載 `stock_notebook_db.json`；若檔案不存在則自動初始化空資料結構。

  2. **寫入**：新增／修改／刪除紀錄時，先更新前端狀態，並呼叫 Google Drive API `PATCH`（multipart upload）覆寫雲端 JSON 檔。

  3. **離線與衝突處理**：可搭配 `localStorage` 作為快取與暫存，並在 JSON 中加入 `updatedAt` 時間戳記避免多裝置覆蓋。

## 7. 未來擴充方向 (Future Roadmap)

* 支援即時股價 API 串接，自動更新未實現損益。

* 支援多幣別（如美股 USD / 台股 TWD）與匯率換算。

* 增加年度股利收入長條圖與資產成長曲線圖。