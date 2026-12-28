# 股票筆記本 (Stock Notebook)

專為個人投資者設計的交易記錄與真實損益計算工具，採用 **Next.js (App Router) + TypeScript + Tailwind CSS + NextAuth + Google Drive API (`appDataFolder`)** 建置。

## 核心功能

- **四種交易類型管理**：買進 (`BUY`)、賣出 (`SELL`)、現金股利 (`CASH_DIVIDEND`)、股票股利 (`STOCK_DIVIDEND`)。
- **台股費用與稅金自動試算**：
  - 手續費預設 `0.1425%`，支援自訂券商折扣（預設 6 折）與最低手續費（整股 20 元、零股 1 元），並可手動覆寫對齊券商對帳單。
  - 證交稅依商品類型自動區分：一般股票 `0.3%`、ETF `0.1%`、債券 ETF `0%`。
- **移動平均成本 (Moving Average Cost) 引擎**：
  - 股票股利自動增加股數並攤低每股平均成本。
  - 現金股利扣除匯費與二代健保補充保費後計入累計股利與含息總報酬率。
- **資料備份與同步**：
  - 支援本機 `localStorage` 即時儲存（免登入即可完整使用）。
  - 支援 CSV（含 UTF-8 BOM 相容 Excel）與 JSON 匯出／匯入。
  - 支援 Google OAuth 登入並同步至個人 Google Drive 隱藏應用程式空間 (`appDataFolder`)。

## 本地開發與測試

```bash
npm install
npm test
npm run dev
```

開啟瀏覽器前往 `http://localhost:3000`。

## Google Cloud Console 與 Vercel 部署設定

1. 複製 `.env.example` 為 `.env.local` 並填入以下環境變數：

```env
GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-client-secret
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=your-generated-random-secret
GOOGLE_API_KEY=your-google-api-key-for-picker
GOOGLE_DRIVE_FILE_ID=
```

2. 於 Google Cloud Console 啟用 **Google Drive API** 與 **Google Picker API**，並在 OAuth 2.0 用戶端設定：
   - 已授權的 JavaScript 來源：`http://localhost:3000`、`https://your-app.vercel.app`
   - 已授權的重新導向 URI：`http://localhost:3000/api/auth/callback/google`、`https://your-app.vercel.app/api/auth/callback/google`
   - OAuth 同意畫面加入 Scope：`https://www.googleapis.com/auth/drive.file`（最小權限，僅能存取您透過 Google Picker 選取或由本 App 建立的檔案）

3. 推送至 GitHub 後於 Vercel 匯入專案並設定相同的 Environment Variables 即可自動部署。
