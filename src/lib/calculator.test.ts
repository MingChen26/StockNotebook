import { describe, expect, it } from 'vitest';
import {
  calculateCashDividendEstimate,
  calculateFee,
  calculatePortfolio,
  calculatePortfolioByYear,
  calculateStockDividendShares,
  calculateTax,
  generateAutoDividendTransactions,
  getHeldSharesOnDate,
  validateSellTransaction,
} from './calculator';
import type { DividendEvent } from './twStockApi';
import { inferAssetType } from './twStockApi';
import { exportTransactionsToCsv, parseTransactionsFromCsv } from './csv';
import { DEFAULT_SETTINGS } from './storage';
import type { Transaction } from '@/types/stock';

describe('calculateFee', () => {
  it('computes discounted fee floored to integer', () => {
    // 1000 * 1000 * 0.001425 * 0.3 = 427.5 -> 427
    expect(calculateFee(1000, 1000, DEFAULT_SETTINGS)).toBe(427);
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
    const result = calculatePortfolio(txs, { '2330': 160 });
    const h = result.holdings[0];

    expect(h.shares).toBe(1100);
    expect(h.totalCost).toBeCloseTo(110100, 4);
    expect(h.avgCost).toBeCloseTo(100.0909, 3);
    expect(h.realizedPnL).toBeCloseTo(54305, 4);
    expect(h.cashDividends).toBe(1940);
    expect(h.marketValue).toBe(176000);
    expect(h.unrealizedPnL).toBeCloseTo(65900, 4);
    expect(h.totalReturn).toBeCloseTo(54305 + 65900 + 1940, 4);
    expect(result.summary.totalROI).toBeCloseTo(((54305 + 65900 + 1940) / 220200) * 100, 3);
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

  it('calculates cash dividend with NHI threshold and stock dividend shares', () => {
    const below = calculateCashDividendEstimate(4.5, 1000);
    expect(below).toEqual({
      grossDividend: 4500,
      remitFee: 10,
      nhiTax: 0,
      netDividend: 4490,
    });

    const above = calculateCashDividendEstimate(5, 5000);
    expect(above).toEqual({
      grossDividend: 25000,
      remitFee: 10,
      nhiTax: 527,
      netDividend: 24463,
    });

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
    expect(y2025.summary.totalUnrealizedPnL).toBe(1100000 - 1000855);

    const y2026 = calculatePortfolioByYear(txs, { '2330': 1300 }, '2026');
    const h2026 = y2026.holdings[0];
    // Prior avgCost = 1000.855, sell 500 -> sellCost = 500427.5
    // Sell revenue = 600000 - 513 - 1800 = 597687
    // Realized P&L = 597687 - 500427.5 = 97259.5
    expect(h2026.shares).toBe(500);
    expect(h2026.realizedPnL).toBeCloseTo(97259.5, 4);
    expect(h2026.cashDividends).toBe(3490);
    expect(h2026.totalInvested).toBeCloseTo(1000855, 4);
    expect(h2026.unrealizedPnL).toBeCloseTo(650000 - 500427.5, 4);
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
