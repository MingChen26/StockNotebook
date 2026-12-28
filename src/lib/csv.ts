import type {
  AssetType,
  Settings,
  StockNotebookDB,
  Transaction,
  TransactionType,
} from '@/types/stock';
import { calculateFee, calculateTax, isAutoDividendId } from './calculator';
import { DEFAULT_SETTINGS } from './storage';
import { inferAssetType } from './twStockApi';

const CSV_HEADERS = [
  'id',
  'date',
  'symbol',
  'name',
  'assetType',
  'type',
  'price',
  'shares',
  'fee',
  'tax',
  'cashDividend',
  'note',
] as const;

const VALID_ASSET_TYPES = new Set<AssetType>(['STOCK', 'ETF', 'BOND_ETF']);
const VALID_TX_TYPES = new Set<TransactionType>([
  'BUY',
  'SELL',
  'CASH_DIVIDEND',
  'STOCK_DIVIDEND',
]);

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tx-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function escapeCsvCell(value: string | number, allowFormula = false): string {
  let str = String(value ?? '');
  if (!allowFormula && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatSymbolForExcelCsv(symbol: string): string {
  const clean = symbol.trim().toUpperCase();
  if (/^0\d+$/.test(clean)) {
    return `="${clean}"`;
  }
  return clean;
}

function stripExcelFormulaWrapper(value: string): string {
  return value.trim().replace(/^="(.*)"$/, '$1').trim();
}

/**
 * Export transactions to RFC4180 CSV with UTF-8 BOM for Excel compatibility.
 */
export function exportTransactionsToCsv(transactions: Transaction[]): string {
  const rows = [CSV_HEADERS.join(',')];
  for (const tx of transactions) {
    const row = [
      escapeCsvCell(tx.id),
      escapeCsvCell(tx.date),
      escapeCsvCell(formatSymbolForExcelCsv(tx.symbol), true),
      escapeCsvCell(tx.name),
      escapeCsvCell(tx.assetType),
      escapeCsvCell(tx.type),
      escapeCsvCell(tx.price),
      escapeCsvCell(tx.shares),
      escapeCsvCell(tx.fee),
      escapeCsvCell(tx.tax),
      escapeCsvCell(tx.cashDividend),
      escapeCsvCell(tx.note),
    ];
    rows.push(row.join(','));
  }
  return `\uFEFF${rows.join('\r\n')}`;
}

function parseCsvRows(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const firstLine = cleaned.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.trim() !== ''));
}

function toSafeNumber(val: string | number | undefined): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
}

export function isValidIsoDate(dateStr: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function normalizeIsoDate(raw: string): string {
  const trimmed = raw.trim();
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(trimmed);
  if (!match) return trimmed;
  const [, y, m, d] = match;
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

export function normalizeTransaction(raw: Partial<Transaction>): Transaction {
  const assetType: AssetType =
    raw.assetType && VALID_ASSET_TYPES.has(raw.assetType) ? raw.assetType : 'STOCK';
  const type: TransactionType =
    raw.type && VALID_TX_TYPES.has(raw.type) ? raw.type : 'BUY';

  const rawId = raw.id && String(raw.id).trim() ? String(raw.id).trim() : '';
  const id = !rawId || isAutoDividendId(rawId) ? generateId() : rawId;

  return {
    id,
    date: normalizeIsoDate(String(raw.date || '')),
    symbol: String(raw.symbol || '').trim().toUpperCase(),
    name: String(raw.name || '').trim(),
    assetType,
    type,
    price: Math.max(0, toSafeNumber(raw.price)),
    shares: Math.max(0, toSafeNumber(raw.shares)),
    fee: Math.max(0, toSafeNumber(raw.fee)),
    tax: Math.max(0, toSafeNumber(raw.tax)),
    cashDividend: Math.max(0, toSafeNumber(raw.cashDividend)),
    note: String(raw.note || '').trim(),
  };
}

/**
 * Parse and validate transactions from CSV (or TSV) text.
 * If settings is provided, missing fee/tax cells on BUY/SELL rows are auto-calculated.
 */
export function parseTransactionsFromCsv(
  csvText: string,
  settings?: Settings,
): Transaction[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new Error('CSV 內容為空或缺少資料列');
  }

  const headerMap = new Map<string, number>();
  rows[0].forEach((header, idx) => {
    headerMap.set(header.trim(), idx);
  });

  if (!headerMap.has('date') || !headerMap.has('symbol') || !headerMap.has('type')) {
    throw new Error('CSV 缺少必要欄位 (date, symbol, type)');
  }

  const transactions: Transaction[] = [];
  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const get = (col: string): string => {
      const idx = headerMap.get(col);
      return idx !== undefined ? row[idx] ?? '' : '';
    };

    const date = normalizeIsoDate(get('date'));
    const symbol = stripExcelFormulaWrapper(get('symbol')).toUpperCase();
    const rawType = get('type').trim() as TransactionType;
    if (!date || !isValidIsoDate(date) || !symbol || !VALID_TX_TYPES.has(rawType)) {
      throw new Error(`第 ${r + 1} 列資料格式無效`);
    }

    const name = get('name').trim();
    const rawAssetType = get('assetType').trim() as AssetType;
    const resolvedAssetType = VALID_ASSET_TYPES.has(rawAssetType)
      ? rawAssetType
      : inferAssetType(symbol, name);

    const price = toSafeNumber(get('price'));
    const shares = toSafeNumber(get('shares'));
    const rawFeeStr = get('fee').trim();
    const rawTaxStr = get('tax').trim();
    const cashDividend = toSafeNumber(get('cashDividend'));

    if (
      price < 0 ||
      shares < 0 ||
      cashDividend < 0 ||
      (rawFeeStr !== '' && toSafeNumber(rawFeeStr) < 0) ||
      (rawTaxStr !== '' && toSafeNumber(rawTaxStr) < 0)
    ) {
      throw new Error(`第 ${r + 1} 列數值不得為負數`);
    }
    if ((rawType === 'BUY' || rawType === 'SELL') && (price <= 0 || shares <= 0)) {
      throw new Error(`第 ${r + 1} 列買賣交易的單價與股數必須大於 0`);
    }

    const fee =
      rawFeeStr === '' && settings && (rawType === 'BUY' || rawType === 'SELL')
        ? calculateFee(price, shares, settings)
        : toSafeNumber(rawFeeStr);

    const tax =
      rawTaxStr === '' && settings && rawType === 'SELL'
        ? calculateTax(price, shares, resolvedAssetType, settings)
        : toSafeNumber(rawTaxStr);

    transactions.push(
      normalizeTransaction({
        id: get('id'),
        date,
        symbol,
        name,
        assetType: resolvedAssetType,
        type: rawType,
        price,
        shares,
        fee,
        tax,
        cashDividend,
        note: get('note'),
      }),
    );
  }

  return transactions;
}

/**
 * Parse imported JSON (either full StockNotebookDB or raw Transaction[]).
 */
export function parseDatabaseJson(jsonText: string): Partial<StockNotebookDB> & { transactions: Transaction[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('JSON 格式解析失敗');
  }

  if (Array.isArray(parsed)) {
    const transactions = parsed.map((item, idx) => {
      const tx = normalizeTransaction(item as Partial<Transaction>);
      if (!tx.symbol || !isValidIsoDate(tx.date)) {
        throw new Error(`JSON 第 ${idx + 1} 筆資料缺少有效日期或股票代號`);
      }
      return tx;
    });
    return { transactions };
  }

  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as StockNotebookDB).transactions)) {
    const db = parsed as Partial<StockNotebookDB>;
    const transactions = (db.transactions ?? []).map((item, idx) => {
      const tx = normalizeTransaction(item as Partial<Transaction>);
      if (!tx.symbol || !isValidIsoDate(tx.date)) {
        throw new Error(`JSON 第 ${idx + 1} 筆資料缺少有效日期或股票代號`);
      }
      return tx;
    });
    return {
      version: db.version ?? 1,
      updatedAt: db.updatedAt ?? new Date().toISOString(),
      transactions,
      settings: db.settings ? { ...DEFAULT_SETTINGS, ...db.settings } : undefined,
      marketPrices: db.marketPrices ?? {},
    };
  }

  throw new Error('不支援的 JSON 資料結構');
}
