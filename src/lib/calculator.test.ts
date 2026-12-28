import { describe, expect, it } from 'vitest';
import {
  calculateCashDividendEstimate,
  calculateFee,
  calculatePortfolio,
  calculatePortfolioByYear,
  calculateRealizedByYear,
  calculateStockDividendShares,
  calculateTax,
  generateAutoDividendTransactions,
  getHeldSharesOnDate,
  validateSellTransaction,
  validateSymbolTimeline,
} from './calculator';
import type { DividendEvent } from './twStockApi';
import { inferAssetType, isValidStockSymbol } from './twStockApi';
import {
  DriveFileAccessError,
  extractDriveFileId,
  isValidStockNotebookDbShape,
  resolveTargetDriveFileId,
} from './googleDrive';
import {
  exportTransactionsToCsv,
  parseDatabaseJson,
  parseTransactionsFromCsv,
} from './csv';
import { DEFAULT_SETTINGS } from './storage';
import type { Transaction } from '@/types/stock';

describe('calculateFee', () => {
  it('computes discounted fee floored to integer', () => {
    // 1000 * 1000 * 0.001425 * 1 = 1425
    expect(calculateFee(1000, 1000, DEFAULT_SETTINGS)).toBe(1425);
  });

  it('enforces standard minimum fee for >= 1000 shares', () => {
    // 10 * 1000 * 0.001425 * 0.6 = 8.55 -> 8 -> clamped to 20
    expect(calculateFee(10, 1000, DEFAULT_SETTINGS)).toBe(20);
  });

  it('enforces odd-lot minimum fee for < 1000 shares', () => {
    // 10 * 100 * 0.001425 * 0.6 = 0.855 -> 0 -> clamped to 1
    expect(calculateFee(10, 100, DEFAULT_SETTINGS)).toBe(1);
  });
});

describe('calculateTax', () => {
  it('uses 0.3% for STOCK, 0.1% for ETF, and 0% for BOND_ETF', () => {
    expect(calculateTax(100, 1000, 'STOCK', DEFAULT_SETTINGS)).toBe(300);
    expect(calculateTax(100, 1000, 'ETF', DEFAULT_SETTINGS)).toBe(100);
    expect(calculateTax(100, 1000, 'BOND_ETF', DEFAULT_SETTINGS)).toBe(0);
  });
});

describe('calculatePortfolio (Moving Average Cost)', () => {
  it('handles multiple buys, stock dividend dilution, partial sell, cash dividend, and full sell', () => {
    const txs: Transaction[] = [
      {
        id: '1',
        date: '2026-01-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'BUY',
        price: 100,
        shares: 1000,
        fee: 100,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: '2',
        date: '2026-02-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'BUY',
        price: 120,
        shares: 1000,
        fee: 100,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: '3',
        date: '2026-03-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'STOCK_DIVIDEND',
        price: 0,
        shares: 200,
        fee: 0,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: '4',
        date: '2026-04-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'CASH_DIVIDEND',
        price: 0,
        shares: 0,
        fee: 10,
        tax: 50,
        cashDividend: 2000,
        note: '',
      },
      {
        id: '5',
        date: '2026-05-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'SELL',
        price: 150,
        shares: 1100,
        fee: 100,
        tax: 495,
        cashDividend: 0,
        note: '',
      },
    ];

    // Total invested: 100100 + 120100 = 220200
    // After stock dividend: 2200 shares, avgCost = 220200 / 2200 = 100.090909...
    // Cash dividend net: 2000 - 10 - 50 = 1940
    // Sell 1100 shares @ 150: revenue = 165000 - 100 - 495 = 164405
    // Sell cost = 1100 * (220200 / 2200) = 110100
    // Realized P&L = 164405 - 110100 = 54305
    // Remaining: 1100 shares, totalCost = 110100
    // Market value = 1100 * 160 = 176000
    // Estimated sell fee = floor(176000 * 0.001425 * 1) = 250, sell tax = floor(176000 * 0.003) = 528
    // Unrealized P&L = 176000 - 250 - 528 - 110100 = 65122
    const result = calculatePortfolio(txs, { '2330': 160 });
    const h = result.holdings[0];

    expect(h.shares).toBe(1100);
    expect(h.totalCost).toBeCloseTo(110100, 4);
    expect(h.avgCost).toBeCloseTo(100.0909, 3);
    expect(h.realizedPnL).toBeCloseTo(54305, 4);
    expect(h.cashDividends).toBe(1940);
    expect(h.estimatedSellFee).toBe(250);
    expect(h.estimatedSellTax).toBe(528);
    expect(h.marketValue).toBe(175222);
    expect(h.unrealizedPnL).toBeCloseTo(65122, 4);
    expect(h.totalReturn).toBeCloseTo(54305 + 65122 + 1940, 4);
    expect(result.summary.totalROI).toBeCloseTo(((54305 + 65122 + 1940) / 220200) * 100, 3);
  });

  it('resets totalCost to 0 on full sell and allows clean re-buy', () => {
    const txs: Transaction[] = [
      {
        id: '1',
        date: '2026-01-01',
        symbol: '0050',
        name: '元大台灣50',
        assetType: 'ETF',
        type: 'BUY',
        price: 100,
        shares: 1000,
        fee: 85,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: '2',
        date: '2026-02-01',
        symbol: '0050',
        name: '元大台灣50',
        assetType: 'ETF',
        type: 'SELL',
        price: 110,
        shares: 1000,
        fee: 94,
        tax: 110,
        cashDividend: 0,
        note: '',
      },
      {
        id: '3',
        date: '2026-03-01',
        symbol: '0050',
        name: '元大台灣50',
        assetType: 'ETF',
        type: 'BUY',
        price: 120,
        shares: 500,
        fee: 51,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
    ];

    const result = calculatePortfolio(txs, { '0050': 125 });
    const h = result.holdings[0];
    expect(h.shares).toBe(500);
    expect(h.totalCost).toBe(60051);
    expect(h.avgCost).toBeCloseTo(120.102, 3);
    expect(h.realizedPnL).toBe((110000 - 94 - 110) - 100085);
  });
});

describe('CSV export & import round-trip', () => {
  it('exports and parses transactions preserving fields and special characters', () => {
    const txs: Transaction[] = [
      {
        id: 'tx-1',
        date: '2026-05-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'BUY',
        price: 1000,
        shares: 1000,
        fee: 855,
        tax: 0,
        cashDividend: 0,
        note: '測試, "引號" 備註',
      },
    ];

    const csv = exportTransactionsToCsv(txs);
    const parsed = parseTransactionsFromCsv(csv);
    expect(parsed).toEqual(txs);
  });

  it('preserves leading zeros like 0056 for Excel and restores them on import', () => {
    const txs: Transaction[] = [
      {
        id: 'tx-etf',
        date: '2026-06-01',
        symbol: '0056',
        name: '元大高股息',
        assetType: 'ETF',
        type: 'BUY',
        price: 40,
        shares: 1000,
        fee: 20,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
    ];

    const csv = exportTransactionsToCsv(txs);
    expect(csv).toContain('"=""0056"""');
    const parsed = parseTransactionsFromCsv(csv);
    expect(parsed[0].symbol).toBe('0056');
  });

  it('auto-calculates fee/tax and infers assetType on minimal CSV/TSV import', () => {
    const tsv = [
      'date\tsymbol\tname\ttype\tprice\tshares',
      '2026-06-01\t0056\t元大高股息\tSELL\t100\t1000',
    ].join('\n');

    const parsed = parseTransactionsFromCsv(tsv, DEFAULT_SETTINGS);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].symbol).toBe('0056');
    expect(parsed[0].assetType).toBe('ETF');
    expect(parsed[0].fee).toBe(142);
    expect(parsed[0].tax).toBe(100);
  });

  it('normalizes Excel YYYY/M/D dates on import so auto-dividends compute accurately', () => {
    const csv = [
      'date,symbol,name,type,price,shares',
      '2025/1/5,2884,玉山金,BUY,27,1000',
    ].join('\n');

    const parsed = parseTransactionsFromCsv(csv, DEFAULT_SETTINGS);
    expect(parsed[0].date).toBe('2025-01-05');

    const auto = generateAutoDividendTransactions(
      parsed,
      {
        '2884': [
          {
            id: 'ev-2025',
            year: '113年',
            exDividendDate: '2025-07-22',
            paymentDate: '2025-08-15',
            cashDividendPerShare: 1.2,
            stockDividendPerShare: 0.5,
            source: 'FINMIND',
          },
        ],
      },
      '2026-12-28',
    );

    expect(auto).toHaveLength(2);
    expect(auto.find((t) => t.type === 'CASH_DIVIDEND')?.cashDividend).toBe(1200);
    expect(auto.find((t) => t.type === 'STOCK_DIVIDEND')?.shares).toBe(50);
  });
});

describe('inferAssetType & dividend helpers', () => {
  it('infers STOCK, ETF, and BOND_ETF from symbol and name', () => {
    expect(inferAssetType('2330', '台積電')).toBe('STOCK');
    expect(inferAssetType('0050', '元大台灣50')).toBe('ETF');
    expect(inferAssetType('00679B', '元大美債20年')).toBe('BOND_ETF');
  });

  it('calculates held shares strictly before ex-dividend date', () => {
    const txs: Transaction[] = [
      {
        id: '1',
        date: '2026-01-10',
        symbol: '2884',
        name: '玉山金',
        assetType: 'STOCK',
        type: 'BUY',
        price: 27,
        shares: 5000,
        fee: 115,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: '2',
        date: '2026-05-01',
        symbol: '2884',
        name: '玉山金',
        assetType: 'STOCK',
        type: 'STOCK_DIVIDEND',
        price: 0,
        shares: 500,
        fee: 0,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: '3',
        date: '2026-07-01',
        symbol: '2884',
        name: '玉山金',
        assetType: 'STOCK',
        type: 'SELL',
        price: 29,
        shares: 1000,
        fee: 25,
        tax: 87,
        cashDividend: 0,
        note: '',
      },
      {
        id: '4',
        date: '2026-08-12',
        symbol: '2884',
        name: '玉山金',
        assetType: 'STOCK',
        type: 'BUY',
        price: 28,
        shares: 2000,
        fee: 48,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
    ];

    expect(getHeldSharesOnDate(txs, '2884', '2026-08-12')).toBe(4500);
    expect(getHeldSharesOnDate(txs, '2884', '2026-04-01')).toBe(5000);
  });

  it('calculates cash dividend with NHI threshold, combined stock dividend, and ETF 54C ratio', () => {
    const below = calculateCashDividendEstimate(4.5, 1000);
    expect(below).toEqual({
      grossDividend: 4500,
      remitFee: 10,
      nhiTax: 0,
      netDividend: 4490,
      nhiTaxableBase: 4500,
    });

    const above = calculateCashDividendEstimate(5, 5000);
    expect(above).toEqual({
      grossDividend: 25000,
      remitFee: 10,
      nhiTax: 527,
      netDividend: 24463,
      nhiTaxableBase: 25000,
    });

    // Cash 15,000 + Stock 600 shares * 10 = 21,000 >= 20,000 -> NHI = floor(21000 * 0.0211) = 443
    const combined = calculateCashDividendEstimate(1.5, 10000, {
      stockShares: 600,
      assetType: 'STOCK',
    });
    expect(combined).toEqual({
      grossDividend: 15000,
      remitFee: 10,
      nhiTax: 443,
      netDividend: 14547,
      nhiTaxableBase: 21000,
    });

    // ETF with 17.97% 54C on 34,400 gross -> 54C = 6,181 < 20,000 -> NHI = 0
    const etfLow54C = calculateCashDividendEstimate(1.72, 20000, {
      assetType: 'ETF',
      ratio54C: 17.97,
    });
    expect(etfLow54C.nhiTaxableBase).toBe(6181);
    expect(etfLow54C.nhiTax).toBe(0);

    // ETF with 80% 54C on 30,000 gross -> 54C = 24,000 >= 20,000 -> NHI = floor(24000 * 0.0211) = 506
    const etfHigh54C = calculateCashDividendEstimate(1.5, 20000, {
      assetType: 'ETF',
      ratio54C: 80,
    });
    expect(etfHigh54C.nhiTaxableBase).toBe(24000);
    expect(etfHigh54C.nhiTax).toBe(506);

    // BOND_ETF is exempt from NHI
    const bond = calculateCashDividendEstimate(1.5, 20000, {
      assetType: 'BOND_ETF',
    });
    expect(bond.nhiTaxableBase).toBe(0);
    expect(bond.nhiTax).toBe(0);

    expect(calculateStockDividendShares(0.5, 5000)).toBe(250);
  });
});

describe('generateAutoDividendTransactions', () => {
  it('compounds stock dividends across years, skips future events, and deduplicates manual records', () => {
    const txs: Transaction[] = [
      {
        id: 'b1',
        date: '2025-01-10',
        symbol: '2884',
        name: '玉山金',
        assetType: 'STOCK',
        type: 'BUY',
        price: 27,
        shares: 1000,
        fee: 23,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 'manual-cash-2025',
        date: '2025-08-15',
        symbol: '2884',
        name: '玉山金',
        assetType: 'STOCK',
        type: 'CASH_DIVIDEND',
        price: 0,
        shares: 0,
        fee: 10,
        tax: 0,
        cashDividend: 1200,
        note: '手動已登錄',
      },
    ];

    const dividendsBySymbol: Record<string, DividendEvent[]> = {
      '2884': [
        {
          id: 'ev-2025',
          year: '113年',
          exDividendDate: '2025-07-22',
          paymentDate: '2025-08-15',
          cashDividendPerShare: 1.2,
          stockDividendPerShare: 1.0, // +100 shares -> 1100 shares
          source: 'FINMIND',
        },
        {
          id: 'ev-2026',
          year: '114年',
          exDividendDate: '2026-07-01',
          paymentDate: '2026-07-27',
          cashDividendPerShare: 1.4, // 1100 * 1.4 = 1540
          stockDividendPerShare: 0,
          source: 'FINMIND',
        },
        {
          id: 'ev-future',
          year: '115年',
          exDividendDate: '2027-07-01',
          paymentDate: '2027-07-27',
          cashDividendPerShare: 2.0,
          stockDividendPerShare: 0,
          source: 'FINMIND',
        },
      ],
    };

    const auto = generateAutoDividendTransactions(txs, dividendsBySymbol, '2026-12-28');

    // 2025 cash is deduplicated against manual-cash-2025; 2025 stock (+100) and 2026 cash (1540) are generated; 2027 is skipped
    expect(auto).toHaveLength(2);
    expect(auto[0].type).toBe('STOCK_DIVIDEND');
    expect(auto[0].shares).toBe(100);
    expect(auto[1].type).toBe('CASH_DIVIDEND');
    expect(auto[1].cashDividend).toBe(1540);
  });
});

describe('calculatePortfolioByYear', () => {
  it('scopes realized P&L and dividends to target year while preserving prior-year cost basis', () => {
    const txs: Transaction[] = [
      {
        id: 'b2025',
        date: '2025-03-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'BUY',
        price: 1000,
        shares: 1000,
        fee: 855,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 's2026',
        date: '2026-06-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'SELL',
        price: 1200,
        shares: 500,
        fee: 513,
        tax: 1800,
        cashDividend: 0,
        note: '',
      },
      {
        id: 'd2026',
        date: '2026-07-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'CASH_DIVIDEND',
        price: 0,
        shares: 0,
        fee: 10,
        tax: 0,
        cashDividend: 3500,
        note: '',
      },
    ];

    const y2025 = calculatePortfolioByYear(txs, { '2330': 1100 }, '2025');
    expect(y2025.holdings[0].shares).toBe(1000);
    expect(y2025.summary.totalRealizedPnL).toBe(0);
    expect(y2025.summary.totalCashDividends).toBe(0);
    // 1100000 - floor(1100000 * 0.001425 * 1)=1567 - 3300 - 1000855 = 94278
    expect(y2025.summary.totalUnrealizedPnL).toBe(94278);

    const y2026 = calculatePortfolioByYear(txs, { '2330': 1300 }, '2026');
    const h2026 = y2026.holdings[0];
    // Prior avgCost = 1000.855, sell 500 -> sellCost = 500427.5
    // Sell revenue = 600000 - 513 - 1800 = 597687
    // Realized P&L = 597687 - 500427.5 = 97259.5
    // Unrealized: 650000 - floor(650000 * 0.001425 * 1)=926 - 1950 - 500427.5 = 146696.5
    expect(h2026.shares).toBe(500);
    expect(h2026.realizedPnL).toBeCloseTo(97259.5, 4);
    expect(h2026.cashDividends).toBe(3490);
    expect(h2026.totalInvested).toBeCloseTo(1000855, 4);
    expect(h2026.unrealizedPnL).toBeCloseTo(146696.5, 4);
  });

  it('deducts estimated sell fee and asset-type sell tax from unrealizedPnL', () => {
    const txs: Transaction[] = [
      {
        id: 's',
        date: '2026-01-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'BUY',
        price: 100,
        shares: 1000,
        fee: 42,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 'e',
        date: '2026-01-01',
        symbol: '0050',
        name: '元大台灣50',
        assetType: 'ETF',
        type: 'BUY',
        price: 100,
        shares: 1000,
        fee: 42,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 'b',
        date: '2026-01-01',
        symbol: '00679B',
        name: '元大美債20年',
        assetType: 'BOND_ETF',
        type: 'BUY',
        price: 100,
        shares: 1000,
        fee: 42,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
    ];

    const res = calculatePortfolio(txs, { '2330': 100, '0050': 100, '00679B': 100 });
    const stock = res.holdings.find((h) => h.symbol === '2330')!;
    const etf = res.holdings.find((h) => h.symbol === '0050')!;
    const bond = res.holdings.find((h) => h.symbol === '00679B')!;

    // Each grossMarketValue = 100000, totalCost = 100042, estSellFee = floor(100000 * 0.001425 * 1) = 142
    expect(stock.estimatedSellTax).toBe(300);
    expect(stock.marketValue).toBe(100000 - 142 - 300);
    expect(stock.unrealizedPnL).toBe(stock.marketValue - 100042);

    expect(etf.estimatedSellTax).toBe(100);
    expect(etf.marketValue).toBe(100000 - 142 - 100);
    expect(etf.unrealizedPnL).toBe(etf.marketValue - 100042);

    expect(bond.estimatedSellTax).toBe(0);
    expect(bond.marketValue).toBe(100000 - 142 - 0);
    expect(bond.unrealizedPnL).toBe(bond.marketValue - 100042);
  });
});

describe('validateSellTransaction', () => {
  const baseTxs: Transaction[] = [
    {
      id: 'b1',
      date: '2026-01-10',
      symbol: '2330',
      name: '台積電',
      assetType: 'STOCK',
      type: 'BUY',
      price: 1000,
      shares: 1000,
      fee: 427,
      tax: 0,
      cashDividend: 0,
      note: '',
    },
    {
      id: 'sd1',
      date: '2026-03-01',
      symbol: '2330',
      name: '台積電',
      assetType: 'STOCK',
      type: 'STOCK_DIVIDEND',
      price: 0,
      shares: 100,
      fee: 0,
      tax: 0,
      cashDividend: 0,
      note: '',
    },
    {
      id: 's1',
      date: '2026-05-01',
      symbol: '2330',
      name: '台積電',
      assetType: 'STOCK',
      type: 'SELL',
      price: 1100,
      shares: 400,
      fee: 188,
      tax: 1320,
      cashDividend: 0,
      note: '',
    },
  ];

  it('allows selling up to held shares including stock dividends', () => {
    const ok = validateSellTransaction(baseTxs, {
      symbol: '2330',
      date: '2026-06-01',
      shares: 700,
    });
    expect(ok.valid).toBe(true);
    expect(ok.availableOnDate).toBe(700);
  });

  it('rejects selling more than held shares on target date', () => {
    const fail = validateSellTransaction(baseTxs, {
      symbol: '2330',
      date: '2026-06-01',
      shares: 701,
    });
    expect(fail.valid).toBe(false);
    expect(fail.availableOnDate).toBe(700);
  });

  it('excludes self when editing an existing sell and catches backdated oversell', () => {
    const editOk = validateSellTransaction(baseTxs, {
      id: 's1',
      symbol: '2330',
      date: '2026-05-01',
      shares: 1100,
    });
    expect(editOk.valid).toBe(true);
    expect(editOk.availableOnDate).toBe(1100);

    const backdatedFail = validateSellTransaction(baseTxs, {
      symbol: '2330',
      date: '2026-02-01',
      shares: 800, // leaves 200 + 100 = 300 on 2026-05-01, breaking s1 (400)
    });
    expect(backdatedFail.valid).toBe(false);
  });
});

describe('calculateRealizedByYear', () => {
  it('returns only realized sell P&L and net cash dividends for the target year', () => {
    const txs: Transaction[] = [
      {
        id: 'b2025',
        date: '2025-03-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'BUY',
        price: 1000,
        shares: 1000,
        fee: 427,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 's2026',
        date: '2026-06-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'SELL',
        price: 1200,
        shares: 500,
        fee: 256,
        tax: 1800,
        cashDividend: 0,
        note: '',
      },
      {
        id: 'd2026',
        date: '2026-07-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'CASH_DIVIDEND',
        price: 0,
        shares: 0,
        fee: 10,
        tax: 0,
        cashDividend: 3500,
        note: '',
      },
    ];

    const r2025 = calculateRealizedByYear(txs, '2025');
    expect(r2025.holdings).toHaveLength(0);
    expect(r2025.summary.totalRealizedReturn).toBe(0);

    const r2026 = calculateRealizedByYear(txs, '2026');
    expect(r2026.holdings).toHaveLength(1);
    const h = r2026.holdings[0];
    // avgCost = 1000.427, sellCost = 500213.5, sellRevenue = 600000 - 256 - 1800 = 597944
    expect(h.soldShares).toBe(500);
    expect(h.sellCost).toBeCloseTo(500213.5, 4);
    expect(h.sellRevenue).toBe(597944);
    expect(h.realizedPnL).toBeCloseTo(597944 - 500213.5, 4);
    expect(h.cashDividends).toBe(3490);
    expect(h.totalRealizedReturn).toBeCloseTo(597944 - 500213.5 + 3490, 4);
    expect(r2026.summary.sellCount).toBe(1);
  });

  it('combines stock dividend par value and ETF 54C ratio in generateAutoDividendTransactions', () => {
    const txs: Transaction[] = [
      {
        id: 'b-stock',
        date: '2026-01-05',
        symbol: '2887',
        name: '台新金',
        assetType: 'STOCK',
        type: 'BUY',
        price: 18,
        shares: 10000,
        fee: 77,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 'b-etf',
        date: '2026-01-05',
        symbol: '0056',
        name: '元大高股息',
        assetType: 'ETF',
        type: 'BUY',
        price: 38,
        shares: 20000,
        fee: 325,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
    ];

    const auto = generateAutoDividendTransactions(
      txs,
      {
        '2887': [
          {
            id: '2887-2026',
            year: '115年',
            exDividendDate: '2026-07-10',
            paymentDate: '2026-08-10',
            cashDividendPerShare: 1.5, // 15,000
            stockDividendPerShare: 0.6, // 600 shares -> face value 6,000; total = 21,000 -> NHI = 443
            source: 'FINMIND',
          },
        ],
        '0056': [
          {
            id: '0056-2026',
            year: '115年',
            exDividendDate: '2026-10-22',
            paymentDate: '2026-11-11',
            cashDividendPerShare: 1.72, // 34,400
            stockDividendPerShare: 0,
            ratio54C: 17.97, // 54C = 6,181 < 20,000 -> NHI = 0
            source: 'FINMIND',
          },
        ],
      },
      '2026-12-28',
    );

    const stockCash = auto.find((t) => t.symbol === '2887' && t.type === 'CASH_DIVIDEND');
    expect(stockCash?.cashDividend).toBe(15000);
    expect(stockCash?.tax).toBe(443);

    const etfCash = auto.find((t) => t.symbol === '0056' && t.type === 'CASH_DIVIDEND');
    expect(etfCash?.cashDividend).toBe(34400);
    expect(etfCash?.tax).toBe(0);
  });
});

describe('extractDriveFileId', () => {
  it('extracts Drive file ID from URLs and raw IDs', () => {
    expect(extractDriveFileId('1AbCdEfGhIjKlMnOpQrStUvWxYz')).toBe(
      '1AbCdEfGhIjKlMnOpQrStUvWxYz',
    );
    expect(
      extractDriveFileId(
        'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
      ),
    ).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz');
    expect(
      extractDriveFileId('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz'),
    ).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz');
  });
});

describe('security & timeline integrity', () => {
  it('validates Taiwan stock symbol format', () => {
    expect(isValidStockSymbol('2330')).toBe(true);
    expect(isValidStockSymbol('00679B')).toBe(true);
    expect(isValidStockSymbol('2330;DROP')).toBe(false);
    expect(isValidStockSymbol('12')).toBe(false);
  });

  it('neutralizes Excel formula injection in CSV export for note and name', () => {
    const txs: Transaction[] = [
      {
        id: 'csv-sec-1',
        date: '2026-05-01',
        symbol: '0050',
        name: '=HYPERLINK("http://evil.com")',
        assetType: 'ETF',
        type: 'BUY',
        price: 100,
        shares: 1000,
        fee: 42,
        tax: 0,
        cashDividend: 0,
        note: '+CMD|calc',
      },
    ];
    const csv = exportTransactionsToCsv(txs);
    expect(csv).toContain('"=""0050"""');
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'+CMD|calc");
  });

  it('detects oversell when a buy transaction is removed or reduced in timeline', () => {
    const txs: Transaction[] = [
      {
        id: 'b1',
        date: '2026-01-10',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'BUY',
        price: 1000,
        shares: 1000,
        fee: 427,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 's1',
        date: '2026-05-01',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'SELL',
        price: 1100,
        shares: 800,
        fee: 264,
        tax: 2640,
        cashDividend: 0,
        note: '',
      },
    ];
    expect(validateSymbolTimeline(txs, '2330').valid).toBe(true);
    const reduced = txs.map((t) => (t.id === 'b1' ? { ...t, shares: 500 } : t));
    expect(validateSymbolTimeline(reduced, '2330').valid).toBe(false);
    const deleted = txs.filter((t) => t.id !== 'b1');
    expect(validateSymbolTimeline(deleted, '2330').valid).toBe(false);
  });

  it('resolves Drive target fileId from explicit picker selection or env fallback', () => {
    expect(() => resolveTargetDriveFileId(null, '')).toThrow(DriveFileAccessError);
    expect(resolveTargetDriveFileId(null, '1EnvFileId123')).toBe('1EnvFileId123');
    expect(
      resolveTargetDriveFileId(
        'https://drive.google.com/file/d/1PickedFileId456/view',
        '1EnvFileId123',
      ),
    ).toBe('1PickedFileId456');
  });
});

describe('calculateRealizedByYear', () => {
  it('computes cash dividend yield against holding cost basis when no sells occurred in the target year', () => {
    const txs: Transaction[] = [
      {
        id: 'b1',
        date: '2025-01-10',
        symbol: '0056',
        name: '元大高股息',
        assetType: 'ETF',
        type: 'BUY',
        price: 30,
        shares: 1000,
        fee: 0,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 'b2',
        date: '2025-02-10',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'BUY',
        price: 1000,
        shares: 100,
        fee: 0,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 'd1',
        date: '2026-07-15',
        symbol: '0056',
        name: '元大高股息',
        assetType: 'ETF',
        type: 'CASH_DIVIDEND',
        price: 0,
        shares: 0,
        fee: 10,
        tax: 0,
        cashDividend: 1510,
        note: '',
      },
    ];

    const result = calculateRealizedByYear(txs, '2026');
    expect(result.summary.totalSellCost).toBe(0);
    expect(result.summary.totalCashDividends).toBe(1500);
    // 0056 cost (30,000) + 2330 cost (100,000) = 130,000
    expect(result.summary.totalHoldingCostBasis).toBe(130000);
    expect(result.summary.cashDividendYield).toBeCloseTo((1500 / 130000) * 100, 6);

    expect(result.holdings).toHaveLength(1);
    expect(result.holdings[0].symbol).toBe('0056');
    expect(result.holdings[0].holdingCostBasis).toBe(30000);
    expect(result.holdings[0].cashDividendYield).toBeCloseTo(5, 6);
  });

  it('uses holdingCostBasis + sellCost as realizedROI denominator in mixed sell-and-hold years', () => {
    const txs: Transaction[] = [
      {
        id: 'b1',
        date: '2025-01-10',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'BUY',
        price: 1000,
        shares: 1000,
        fee: 0,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 's1',
        date: '2026-03-10',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'SELL',
        price: 1100,
        shares: 10,
        fee: 0,
        tax: 0,
        cashDividend: 0,
        note: '',
      },
      {
        id: 'd1',
        date: '2026-06-15',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'CASH_DIVIDEND',
        price: 0,
        shares: 0,
        fee: 10,
        tax: 0,
        cashDividend: 50010,
        note: '',
      },
    ];

    const result = calculateRealizedByYear(txs, '2026');
    // Sell cost: 10,000, Sell revenue: 11,000 -> realizedPnL = 1,000 (10% spread rate)
    // Remaining cost basis: 990,000; cashDividends = 50,000 -> totalRealizedReturn = 51,000
    // realizedROI = 51,000 / (990,000 + 10,000) * 100 = 5.1%
    expect(result.summary.totalSellCost).toBe(10000);
    expect(result.summary.totalHoldingCostBasis).toBe(990000);
    expect(result.summary.totalRealizedReturn).toBe(51000);
    expect(result.summary.realizedROI).toBeCloseTo(5.1, 6);

    expect(result.holdings[0].realizedPnLRate).toBeCloseTo(10, 6);
    expect(result.holdings[0].realizedROI).toBeCloseTo(5.1, 6);
  });
});

describe('security and import validation', () => {
  it('validates Google Drive JSON shape to avoid overwriting unrelated files', () => {
    expect(isValidStockNotebookDbShape({ hello: 'world' })).toBe(false);
    expect(isValidStockNotebookDbShape([1, 2, 3])).toBe(false);
    expect(isValidStockNotebookDbShape(null)).toBe(false);
    expect(
      isValidStockNotebookDbShape({ version: 1, updatedAt: '2026-01-01', transactions: [] }),
    ).toBe(true);
  });

  it('rejects invalid dates and negative values on CSV/JSON import and replaces auto-div IDs', () => {
    const badDateCsv = [
      'id,date,symbol,name,assetType,type,price,shares,fee,tax,cashDividend,note',
      '1,2026-02-30,2330,台積電,STOCK,BUY,1000,100,0,0,0,',
    ].join('\n');
    expect(() => parseTransactionsFromCsv(badDateCsv)).toThrow();

    const negativeCsv = [
      'id,date,symbol,name,assetType,type,price,shares,fee,tax,cashDividend,note',
      '1,2026-02-10,2330,台積電,STOCK,BUY,1000,-100,0,0,0,',
    ].join('\n');
    expect(() => parseTransactionsFromCsv(negativeCsv)).toThrow();

    const autoDivJson = JSON.stringify([
      {
        id: 'auto-div-ev-1',
        date: '2026-06-15',
        symbol: '2330',
        name: '台積電',
        assetType: 'STOCK',
        type: 'CASH_DIVIDEND',
        price: 0,
        shares: 0,
        fee: 10,
        tax: 0,
        cashDividend: 1000,
        note: '',
      },
    ]);
    const parsed = parseDatabaseJson(autoDivJson);
    expect(parsed.transactions[0].id.startsWith('auto-div-')).toBe(false);

    const badDateJson = JSON.stringify([
      { date: '2026-99-99', symbol: '2330', type: 'BUY', price: 100, shares: 10 },
    ]);
    expect(() => parseDatabaseJson(badDateJson)).toThrow();
  });
});
