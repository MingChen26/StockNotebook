import type { Settings, StockNotebookDB } from '@/types/stock';
import type { AutoBackupConfig } from './backup';
import type { DividendEvent } from './twStockApi';

export const LOCAL_STORAGE_KEY = 'stock_notebook_db_v1';
export const DIVIDEND_CACHE_STORAGE_KEY = 'stock_notebook_dividends_cache_v2';
export const DRIVE_FILE_ID_STORAGE_KEY = 'stock_notebook_drive_file_id_v1';
export const DRIVE_BACKUP_CONFIG_STORAGE_KEY = 'stock_notebook_drive_backup_v1';
export const LIVE_PRICES_CACHE_KEY = 'stock_notebook_live_prices_v1';
const APP_LOCK_STORAGE_KEY = 'stock_notebook_app_lock_v1';

export const DEFAULT_SETTINGS: Settings = {
  defaultFeeRate: 0.001425,
  feeDiscount: 1,
  minFee: 20,
  oddLotMinFee: 1,
  stockTaxRate: 0.003,
  etfTaxRate: 0.001,
  bondEtfTaxRate: 0,
};

export function createEmptyDB(): StockNotebookDB {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    transactions: [],
    settings: { ...DEFAULT_SETTINGS },
    marketPrices: {},
  };
}

function healStoredDate(raw: string): string {
  const trimmed = String(raw || '').trim();
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(trimmed);
  if (!match) return trimmed;
  const [, y, m, d] = match;
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

export function loadLocalDB(): StockNotebookDB {
  if (typeof window === 'undefined') {
    return createEmptyDB();
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      return createEmptyDB();
    }
    const parsed = JSON.parse(raw) as Partial<StockNotebookDB>;
    const transactions = Array.isArray(parsed.transactions)
      ? parsed.transactions.map((tx) => ({
          ...tx,
          date: healStoredDate(tx.date),
          symbol: String(tx.symbol || '').trim().toUpperCase(),
        }))
      : [];
    return {
      version: parsed.version ?? 1,
      updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      transactions,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      marketPrices: parsed.marketPrices ?? {},
    };
  } catch {
    return createEmptyDB();
  }
}

export function saveLocalDB(db: StockNotebookDB): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function loadDividendCache(): Record<string, DividendEvent[]> {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(DIVIDEND_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, DividendEvent[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveDividendCache(cache: Record<string, DividendEvent[]>): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(DIVIDEND_CACHE_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSelectedDriveFileId(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  try {
    return window.localStorage.getItem(DRIVE_FILE_ID_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveSelectedDriveFileId(fileId: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const trimmed = fileId.trim();
    if (trimmed) {
      window.localStorage.setItem(DRIVE_FILE_ID_STORAGE_KEY, trimmed);
    } else {
      window.localStorage.removeItem(DRIVE_FILE_ID_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadDriveBackupConfig(): AutoBackupConfig | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(DRIVE_BACKUP_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AutoBackupConfig>;
    if (!parsed || typeof parsed.folderId !== 'string' || !parsed.folderId.trim()) {
      return null;
    }
    return {
      folderId: parsed.folderId.trim(),
      folderName:
        typeof parsed.folderName === 'string' && parsed.folderName.trim()
          ? parsed.folderName.trim()
          : 'Google Drive 資料夾',
      lastBackupMonth:
        typeof parsed.lastBackupMonth === 'string' && parsed.lastBackupMonth.trim()
          ? parsed.lastBackupMonth.trim()
          : null,
      lastBackupAt:
        typeof parsed.lastBackupAt === 'string' && parsed.lastBackupAt.trim()
          ? parsed.lastBackupAt.trim()
          : null,
    };
  } catch {
    return null;
  }
}

export function saveDriveBackupConfig(config: AutoBackupConfig | null): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (!config || !config.folderId.trim()) {
      window.localStorage.removeItem(DRIVE_BACKUP_CONFIG_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      DRIVE_BACKUP_CONFIG_STORAGE_KEY,
      JSON.stringify({
        folderId: config.folderId.trim(),
        folderName: config.folderName.trim() || 'Google Drive 資料夾',
        lastBackupMonth: config.lastBackupMonth ?? null,
        lastBackupAt: config.lastBackupAt ?? null,
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLivePricesCache(): Record<string, number> {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(LIVE_PRICES_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, number>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLivePricesCache(prices: Record<string, number>): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(LIVE_PRICES_CACHE_KEY, JSON.stringify(prices));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearLocalUserData(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.removeItem(LOCAL_STORAGE_KEY);
    window.localStorage.removeItem(DRIVE_FILE_ID_STORAGE_KEY);
    window.localStorage.removeItem(DRIVE_BACKUP_CONFIG_STORAGE_KEY);
    window.localStorage.removeItem(DIVIDEND_CACHE_STORAGE_KEY);
    window.localStorage.removeItem(LIVE_PRICES_CACHE_KEY);
    window.localStorage.removeItem(APP_LOCK_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function createSampleDB(): StockNotebookDB {
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    settings: { ...DEFAULT_SETTINGS },
    marketPrices: {
      '2330': 2120,
      '0050': 89.25,
      '2884': 28.4,
    },
    transactions: [
      {
        id: 'sample-1',
        date: '2025-01-15',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'BUY',
        price: 1080,
        shares: 1000,
        fee: 923,
        tax: 0,
        cashDividend: 0,
        note: '長期核心持股建倉',
      },
      {
        id: 'sample-2',
        date: '2025-04-10',
        symbol: '0050',
        name: '元大台灣50',
        assetType: 'ETF',
        type: 'BUY',
        price: 185,
        shares: 2000,
        fee: 316,
        tax: 0,
        cashDividend: 0,
        note: '市值型 ETF 定期投入',
      },
      {
        id: 'sample-3',
        date: '2025-06-20',
        symbol: '2884',
        name: '玉山金',
        assetType: 'STOCK',
        type: 'BUY',
        price: 27,
        shares: 5000,
        fee: 115,
        tax: 0,
        cashDividend: 0,
        note: '金融存股部位',
      },
      {
        id: 'sample-4',
        date: '2026-10-05',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'SELL',
        price: 1950,
        shares: 200,
        fee: 333,
        tax: 1170,
        cashDividend: 0,
        note: '部分獲利了結',
      },
    ],
  };
}
