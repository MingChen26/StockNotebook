import type {
  AssetType,
  ComputedTransaction,
  HoldingSummary,
  PortfolioResult,
  PortfolioSummary,
  Settings,
  Transaction,
  TransactionType,
  YearRealizedHolding,
  YearRealizedResult,
  YearRealizedSummary,
} from '@/types/stock';
import { DEFAULT_SETTINGS } from './storage';
import type { DividendEvent } from './twStockApi';

export const AUTO_DIVIDEND_ID_PREFIX = 'auto-div-';

export function isAutoDividendId(id: string): boolean {
  return id.startsWith(AUTO_DIVIDEND_ID_PREFIX);
}

const TYPE_SORT_ORDER: Record<TransactionType, number> = {
  BUY: 0,
  STOCK_DIVIDEND: 1,
  CASH_DIVIDEND: 2,
  SELL: 3,
};

/**
 * Calculate brokerage fee for a buy/sell transaction.
 * Floors to integer and enforces minimum fee (with odd-lot support for < 1000 shares).
 */
export function calculateFee(price: number, shares: number, settings: Settings): number {
  const amount = price * shares;
  if (amount <= 0 || shares <= 0) {
    return 0;
  }
  const min = shares > 0 && shares < 1000 ? settings.oddLotMinFee : settings.minFee;
  const rawFee = Math.floor(amount * settings.defaultFeeRate * settings.feeDiscount);
  return Math.max(min, rawFee);
}

/**
 * Calculate securities transaction tax for a sell transaction.
 * Floors to integer based on asset type rate.
 */
export function calculateTax(
  price: number,
  shares: number,
  assetType: AssetType,
  settings: Settings,
): number {
  const amount = price * shares;
  if (amount <= 0 || shares <= 0) {
    return 0;
  }
  const rateMap: Record<AssetType, number> = {
    STOCK: settings.stockTaxRate,
    ETF: settings.etfTaxRate,
    BOND_ETF: settings.bondEtfTaxRate,
  };
  const rate = rateMap[assetType] ?? settings.stockTaxRate;
  return Math.floor(amount * rate);
}

interface SymbolAccumulator {
  symbol: string;
  name: string;
  assetType: AssetType;
  shares: number;
  totalCost: number;
  avgCost: number;
  totalInvested: number;
  realizedPnL: number;
  cashDividends: number;
  lastTradePrice: number;
}

/**
 * Compute per-holding and portfolio-wide summaries using Moving Average Cost.
 */
export function calculatePortfolio(
  transactions: Transaction[],
  marketPrices: Record<string, number> = {},
  settings: Settings = DEFAULT_SETTINGS,
): PortfolioResult {
  const indexed = transactions.map((tx, idx) => ({ tx, idx }));

  indexed.sort((a, b) => {
    const dateCmp = a.tx.date.localeCompare(b.tx.date);
    if (dateCmp !== 0) {
      return dateCmp;
    }
    const typeCmp = TYPE_SORT_ORDER[a.tx.type] - TYPE_SORT_ORDER[b.tx.type];
    if (typeCmp !== 0) {
      return typeCmp;
    }
    return a.idx - b.idx;
  });

  const accMap = new Map<string, SymbolAccumulator>();
  const computedTransactions: ComputedTransaction[] = [];

  for (const { tx } of indexed) {
    const symbolKey = tx.symbol.trim().toUpperCase();
    let acc = accMap.get(symbolKey);
    if (!acc) {
      acc = {
        symbol: symbolKey,
        name: tx.name,
        assetType: tx.assetType,
        shares: 0,
        totalCost: 0,
        avgCost: 0,
        totalInvested: 0,
        realizedPnL: 0,
        cashDividends: 0,
        lastTradePrice: 0,
      };
      accMap.set(symbolKey, acc);
    } else {
      if (tx.name) {
        acc.name = tx.name;
      }
      acc.assetType = tx.assetType;
    }

    let netCashFlow = 0;
    let txRealizedPnL: number | null = null;

    if (tx.type === 'BUY') {
      const buyCost = tx.price * tx.shares + tx.fee;
      acc.totalCost += buyCost;
      acc.totalInvested += buyCost;
      acc.shares += tx.shares;
      acc.avgCost = acc.shares > 0 ? acc.totalCost / acc.shares : 0;
      if (tx.price > 0) {
        acc.lastTradePrice = tx.price;
      }
      netCashFlow = -buyCost;
    } else if (tx.type === 'STOCK_DIVIDEND') {
      acc.shares += tx.shares;
      acc.avgCost = acc.shares > 0 ? acc.totalCost / acc.shares : 0;
      netCashFlow = -tx.tax;
    } else if (tx.type === 'CASH_DIVIDEND') {
      const netDiv = tx.cashDividend - tx.fee - tx.tax;
      acc.cashDividends += netDiv;
      netCashFlow = netDiv;
    } else if (tx.type === 'SELL') {
      const sellRevenue = tx.price * tx.shares - tx.fee - tx.tax;
      const sellCost = acc.avgCost * tx.shares;
      txRealizedPnL = sellRevenue - sellCost;
      acc.realizedPnL += txRealizedPnL;

      const remainingShares = Math.max(0, acc.shares - tx.shares);
      if (remainingShares === 0) {
        acc.totalCost = 0;
        acc.avgCost = 0;
      } else {
        acc.totalCost = Math.max(0, acc.totalCost - sellCost);
        acc.avgCost = acc.totalCost / remainingShares;
      }
      acc.shares = remainingShares;
      if (tx.price > 0) {
        acc.lastTradePrice = tx.price;
      }
      netCashFlow = sellRevenue;
    }

    computedTransactions.push({
      ...tx,
      symbol: symbolKey,
      netCashFlow,
      realizedPnL: txRealizedPnL,
      avgCostAfter: acc.avgCost,
      sharesAfter: acc.shares,
    });
  }

  const holdings: HoldingSummary[] = [];
  const summary: PortfolioSummary = {
    totalMarketValue: 0,
    totalCostBasis: 0,
    totalInvested: 0,
    totalRealizedPnL: 0,
    totalUnrealizedPnL: 0,
    totalCashDividends: 0,
    totalReturn: 0,
    totalROI: 0,
  };

  for (const acc of accMap.values()) {
    const manualPrice = marketPrices[acc.symbol];
    const currentPrice =
      typeof manualPrice === 'number' && manualPrice > 0
        ? manualPrice
        : acc.lastTradePrice;
    const grossMarketValue = acc.shares * currentPrice;
    const estimatedSellFee =
      acc.shares > 0 ? calculateFee(currentPrice, acc.shares, settings) : 0;
    const estimatedSellTax =
      acc.shares > 0
        ? calculateTax(currentPrice, acc.shares, acc.assetType, settings)
        : 0;
    const marketValue =
      acc.shares > 0
        ? Math.max(0, grossMarketValue - estimatedSellFee - estimatedSellTax)
        : 0;
    const unrealizedPnL = acc.shares > 0 ? marketValue - acc.totalCost : 0;
    const unrealizedPnLRate =
      acc.shares > 0 && acc.totalCost > 0 ? (unrealizedPnL / acc.totalCost) * 100 : 0;
    const totalReturn = acc.realizedPnL + unrealizedPnL + acc.cashDividends;
    const roi = acc.totalInvested > 0 ? (totalReturn / acc.totalInvested) * 100 : 0;

    holdings.push({
      symbol: acc.symbol,
      name: acc.name,
      assetType: acc.assetType,
      shares: acc.shares,
      avgCost: acc.avgCost,
      totalCost: acc.totalCost,
      totalInvested: acc.totalInvested,
      currentPrice,
      marketValue,
      estimatedSellFee,
      estimatedSellTax,
      unrealizedPnL,
      unrealizedPnLRate,
      realizedPnL: acc.realizedPnL,
      cashDividends: acc.cashDividends,
      totalReturn,
      roi,
      lastTradePrice: acc.lastTradePrice,
    });

    summary.totalMarketValue += marketValue;
    summary.totalCostBasis += acc.totalCost;
    summary.totalInvested += acc.totalInvested;
    summary.totalRealizedPnL += acc.realizedPnL;
    summary.totalUnrealizedPnL += unrealizedPnL;
    summary.totalCashDividends += acc.cashDividends;
  }

  summary.totalReturn =
    summary.totalRealizedPnL + summary.totalUnrealizedPnL + summary.totalCashDividends;
  summary.totalROI =
    summary.totalInvested > 0 ? (summary.totalReturn / summary.totalInvested) * 100 : 0;

  holdings.sort((a, b) => {
    if (a.shares > 0 && b.shares === 0) return -1;
    if (a.shares === 0 && b.shares > 0) return 1;
    return b.marketValue - a.marketValue || a.symbol.localeCompare(b.symbol);
  });

  return {
    holdings,
    summary,
    computedTransactions,
  };
}

/**
 * Compute shares held entering a target ex-dividend date (transactions strictly before targetDate).
 */
export function getHeldSharesOnDate(
  transactions: Transaction[],
  symbol: string,
  targetDate: string,
): number {
  const cleanSymbol = symbol.trim().toUpperCase();
  if (!cleanSymbol || !targetDate) return 0;

  const relevant = transactions
    .filter(
      (tx) =>
        tx.symbol.trim().toUpperCase() === cleanSymbol &&
        tx.date < targetDate &&
        tx.type !== 'CASH_DIVIDEND',
    )
    .slice()
    .sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return TYPE_SORT_ORDER[a.type] - TYPE_SORT_ORDER[b.type];
    });

  let shares = 0;
  for (const tx of relevant) {
    if (tx.type === 'BUY' || tx.type === 'STOCK_DIVIDEND') {
      shares += tx.shares;
    } else if (tx.type === 'SELL') {
      shares = Math.max(0, shares - tx.shares);
    }
  }
  return shares;
}

/**
 * Estimate cash dividend payout with Taiwan remittance fee (10 NTD) and 2.11% NHI supplementary premium.
 * Combines stock dividend par value (stockShares * 10) for stocks and applies per-period 54C ratio for ETFs.
 */
export function calculateCashDividendEstimate(
  cashPerShare: number,
  heldShares: number,
  options?: {
    stockShares?: number;
    assetType?: AssetType;
    ratio54C?: number | null;
  },
): {
  grossDividend: number;
  remitFee: number;
  nhiTax: number;
  netDividend: number;
  nhiTaxableBase: number;
} {
  const grossDividend =
    cashPerShare > 0 && heldShares > 0 ? Math.floor(cashPerShare * heldShares) : 0;
  const stockFaceValue = Math.max(0, options?.stockShares ?? 0) * 10;

  let nhiTaxableBase = 0;
  if (options?.assetType === 'BOND_ETF') {
    nhiTaxableBase = 0;
  } else if (
    options?.assetType === 'ETF' &&
    typeof options?.ratio54C === 'number'
  ) {
    nhiTaxableBase = Math.floor(grossDividend * (options.ratio54C / 100));
  } else {
    nhiTaxableBase = grossDividend + stockFaceValue;
  }

  const nhiTax =
    nhiTaxableBase >= 20000
      ? Math.floor(Math.min(nhiTaxableBase, 10000000) * 0.0211)
      : 0;
  const remitFee = grossDividend > 0 ? 10 : 0;
  const netDividend = Math.max(0, grossDividend - remitFee - nhiTax);
  return { grossDividend, remitFee, nhiTax, netDividend, nhiTaxableBase };
}

/**
 * Calculate stock dividend shares based on Taiwan NT$10 par value per share.
 */
export function calculateStockDividendShares(
  stockPerShare: number,
  heldShares: number,
): number {
  if (stockPerShare <= 0 || heldShares <= 0) return 0;
  return Math.floor((stockPerShare / 10) * heldShares);
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hasManualDividendNear(
  manualTxs: Transaction[],
  type: 'CASH_DIVIDEND' | 'STOCK_DIVIDEND',
  exDate: string,
  payDate: string,
): boolean {
  const exMs = new Date(exDate).getTime();
  const payMs = new Date(payDate || exDate).getTime();
  const windowMs = 45 * 24 * 60 * 60 * 1000;

  return manualTxs.some((tx) => {
    if (tx.type !== type) return false;
    const txMs = new Date(tx.date).getTime();
    if (!Number.isFinite(txMs)) return false;
    return (
      (Number.isFinite(exMs) && Math.abs(txMs - exMs) <= windowMs) ||
      (Number.isFinite(payMs) && Math.abs(txMs - payMs) <= windowMs)
    );
  });
}

/**
 * Automatically generate virtual CASH_DIVIDEND and STOCK_DIVIDEND transactions
 * from user buy/sell history and online dividend events, compounding multi-year stock dividends.
 */
export function generateAutoDividendTransactions(
  transactions: Transaction[],
  dividendsBySymbol: Record<string, DividendEvent[]>,
  todayIso: string = getLocalTodayIso(),
): Transaction[] {
  const bySymbol = new Map<string, Transaction[]>();
  for (const tx of transactions) {
    if (isAutoDividendId(tx.id)) continue;
    const sym = tx.symbol.trim().toUpperCase();
    if (!sym) continue;
    const list = bySymbol.get(sym) ?? [];
    list.push(tx);
    bySymbol.set(sym, list);
  }

  const generated: Transaction[] = [];

  for (const [symbol, symbolTxs] of bySymbol.entries()) {
    const events = dividendsBySymbol[symbol];
    if (!Array.isArray(events) || events.length === 0) continue;

    type TimelineItem =
      | { kind: 'EVENT'; date: string; order: 0; event: DividendEvent }
      | { kind: 'TX'; date: string; order: 1; tx: Transaction };

    const timeline: TimelineItem[] = [];
    for (const tx of symbolTxs) {
      if (tx.type === 'BUY' || tx.type === 'SELL' || tx.type === 'STOCK_DIVIDEND') {
        timeline.push({ kind: 'TX', date: tx.date, order: 1, tx });
      }
    }
    for (const ev of events) {
      if (ev.exDividendDate && ev.exDividendDate <= todayIso) {
        timeline.push({ kind: 'EVENT', date: ev.exDividendDate, order: 0, event: ev });
      }
    }

    timeline.sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return a.order - b.order;
    });

    let shares = 0;
    let latestName = symbolTxs[0]?.name ?? '';
    let latestAssetType: AssetType = symbolTxs[0]?.assetType ?? 'STOCK';

    for (const item of timeline) {
      if (item.kind === 'TX') {
        const { tx } = item;
        if (tx.name) latestName = tx.name;
        latestAssetType = tx.assetType;
        if (tx.type === 'BUY' || tx.type === 'STOCK_DIVIDEND') {
          shares += tx.shares;
        } else if (tx.type === 'SELL') {
          shares = Math.max(0, shares - tx.shares);
        }
        continue;
      }

      if (shares <= 0) continue;
      const ev = item.event;

      const canGenerateStock =
        ev.stockDividendPerShare > 0 &&
        !hasManualDividendNear(
          symbolTxs,
          'STOCK_DIVIDEND',
          ev.exDividendDate,
          ev.exDividendDate,
        );
      const stockShares = canGenerateStock
        ? calculateStockDividendShares(ev.stockDividendPerShare, shares)
        : 0;

      let generatedCash = false;
      if (
        ev.cashDividendPerShare > 0 &&
        !hasManualDividendNear(
          symbolTxs,
          'CASH_DIVIDEND',
          ev.exDividendDate,
          ev.paymentDate,
        )
      ) {
        const est = calculateCashDividendEstimate(ev.cashDividendPerShare, shares, {
          stockShares,
          assetType: latestAssetType,
          ratio54C: ev.ratio54C,
        });
        if (est.grossDividend > 0) {
          generatedCash = true;
          const extraNotes: string[] = [];
          if (latestAssetType === 'ETF' && typeof ev.ratio54C === 'number') {
            extraNotes.push(`54C 占 ${ev.ratio54C}%`);
          }
          if (stockShares > 0 && est.nhiTax > 0) {
            extraNotes.push('含配股面額併計二代健保');
          }
          const extraSuffix = extraNotes.length > 0 ? `，${extraNotes.join('、')}` : '';

          generated.push({
            id: `${AUTO_DIVIDEND_ID_PREFIX}cash-${symbol}-${ev.exDividendDate}`,
            date: ev.paymentDate || ev.exDividendDate,
            symbol,
            name: latestName,
            assetType: latestAssetType,
            type: 'CASH_DIVIDEND',
            price: 0,
            shares: 0,
            fee: est.remitFee,
            tax: est.nhiTax,
            cashDividend: est.grossDividend,
            note: `${ev.year} 現金股利（自動計算：除息 ${ev.exDividendDate}，持股 ${shares} 股 × ${ev.cashDividendPerShare} 元${extraSuffix}）`,
          });
        }
      }

      if (stockShares > 0) {
        const stockOnlyNhi =
          !generatedCash &&
          ev.cashDividendPerShare <= 0 &&
          latestAssetType === 'STOCK' &&
          stockShares * 10 >= 20000
            ? Math.floor(Math.min(stockShares * 10, 10000000) * 0.0211)
            : 0;
        const sharesBefore = shares;
        shares += stockShares;
        generated.push({
          id: `${AUTO_DIVIDEND_ID_PREFIX}stock-${symbol}-${ev.exDividendDate}`,
          date: ev.exDividendDate,
          symbol,
          name: latestName,
          assetType: latestAssetType,
          type: 'STOCK_DIVIDEND',
          price: 0,
          shares: stockShares,
          fee: 0,
          tax: stockOnlyNhi,
          cashDividend: 0,
          note: `${ev.year} 股票股利（自動計算：除權 ${ev.exDividendDate}，持股 ${sharesBefore} 股 × ${ev.stockDividendPerShare} 元）`,
        });
      }
    }
  }

  return generated;
}

/**
 * Compute per-holding and portfolio-wide summaries scoped to a specific year
 * while preserving moving average cost basis from prior years.
 */
export function calculatePortfolioByYear(
  transactions: Transaction[],
  marketPrices: Record<string, number> = {},
  year: string,
  settings: Settings = DEFAULT_SETTINGS,
): PortfolioResult {
  if (!year || year === 'ALL') {
    return calculatePortfolio(transactions, marketPrices, settings);
  }

  const yearEnd = `${year}-12-31`;
  const indexed = transactions
    .filter((tx) => tx.date && tx.date <= yearEnd)
    .map((tx, idx) => ({ tx, idx }));

  indexed.sort((a, b) => {
    const dateCmp = a.tx.date.localeCompare(b.tx.date);
    if (dateCmp !== 0) return dateCmp;
    const typeCmp = TYPE_SORT_ORDER[a.tx.type] - TYPE_SORT_ORDER[b.tx.type];
    if (typeCmp !== 0) return typeCmp;
    return a.idx - b.idx;
  });

  interface YearAccumulator {
    symbol: string;
    name: string;
    assetType: AssetType;
    shares: number;
    totalCost: number;
    avgCost: number;
    lastTradePrice: number;
    startOfYearCostBasis: number;
    heldAtStartOfYear: boolean;
    enteredYear: boolean;
    hadTxInYear: boolean;
    yearInvested: number;
    yearRealizedPnL: number;
    yearCashDividends: number;
  }

  const accMap = new Map<string, YearAccumulator>();
  const yearComputedTransactions: ComputedTransaction[] = [];

  for (const { tx } of indexed) {
    const symbolKey = tx.symbol.trim().toUpperCase();
    let acc = accMap.get(symbolKey);
    if (!acc) {
      acc = {
        symbol: symbolKey,
        name: tx.name,
        assetType: tx.assetType,
        shares: 0,
        totalCost: 0,
        avgCost: 0,
        lastTradePrice: 0,
        startOfYearCostBasis: 0,
        heldAtStartOfYear: false,
        enteredYear: false,
        hadTxInYear: false,
        yearInvested: 0,
        yearRealizedPnL: 0,
        yearCashDividends: 0,
      };
      accMap.set(symbolKey, acc);
    } else {
      if (tx.name) acc.name = tx.name;
      acc.assetType = tx.assetType;
    }

    const inTargetYear = tx.date.startsWith(year);
    if (inTargetYear && !acc.enteredYear) {
      acc.startOfYearCostBasis = acc.totalCost;
      acc.heldAtStartOfYear = acc.shares > 0;
      acc.enteredYear = true;
    }

    let netCashFlow = 0;
    let txRealizedPnL: number | null = null;

    if (tx.type === 'BUY') {
      const buyCost = tx.price * tx.shares + tx.fee;
      acc.totalCost += buyCost;
      acc.shares += tx.shares;
      acc.avgCost = acc.shares > 0 ? acc.totalCost / acc.shares : 0;
      if (tx.price > 0) acc.lastTradePrice = tx.price;
      netCashFlow = -buyCost;
      if (inTargetYear) acc.yearInvested += buyCost;
    } else if (tx.type === 'STOCK_DIVIDEND') {
      acc.shares += tx.shares;
      acc.avgCost = acc.shares > 0 ? acc.totalCost / acc.shares : 0;
      netCashFlow = -tx.tax;
    } else if (tx.type === 'CASH_DIVIDEND') {
      const netDiv = tx.cashDividend - tx.fee - tx.tax;
      netCashFlow = netDiv;
      if (inTargetYear) acc.yearCashDividends += netDiv;
    } else if (tx.type === 'SELL') {
      const sellRevenue = tx.price * tx.shares - tx.fee - tx.tax;
      const sellCost = acc.avgCost * tx.shares;
      txRealizedPnL = sellRevenue - sellCost;
      const remainingShares = Math.max(0, acc.shares - tx.shares);
      if (remainingShares === 0) {
        acc.totalCost = 0;
        acc.avgCost = 0;
      } else {
        acc.totalCost = Math.max(0, acc.totalCost - sellCost);
        acc.avgCost = acc.totalCost / remainingShares;
      }
      acc.shares = remainingShares;
      if (tx.price > 0) acc.lastTradePrice = tx.price;
      netCashFlow = sellRevenue;
      if (inTargetYear) acc.yearRealizedPnL += txRealizedPnL;
    }

    if (inTargetYear) {
      acc.hadTxInYear = true;
      yearComputedTransactions.push({
        ...tx,
        symbol: symbolKey,
        netCashFlow,
        realizedPnL: txRealizedPnL,
        avgCostAfter: acc.avgCost,
        sharesAfter: acc.shares,
      });
    }
  }

  const holdings: HoldingSummary[] = [];
  const summary: PortfolioSummary = {
    totalMarketValue: 0,
    totalCostBasis: 0,
    totalInvested: 0,
    totalRealizedPnL: 0,
    totalUnrealizedPnL: 0,
    totalCashDividends: 0,
    totalReturn: 0,
    totalROI: 0,
  };

  for (const acc of accMap.values()) {
    if (!acc.enteredYear) {
      acc.startOfYearCostBasis = acc.totalCost;
      acc.heldAtStartOfYear = acc.shares > 0;
    }

    if (!acc.heldAtStartOfYear && acc.shares === 0 && !acc.hadTxInYear) {
      continue;
    }

    const manualPrice = marketPrices[acc.symbol];
    const currentPrice =
      typeof manualPrice === 'number' && manualPrice > 0
        ? manualPrice
        : acc.lastTradePrice;
    const grossMarketValue = acc.shares * currentPrice;
    const estimatedSellFee =
      acc.shares > 0 ? calculateFee(currentPrice, acc.shares, settings) : 0;
    const estimatedSellTax =
      acc.shares > 0
        ? calculateTax(currentPrice, acc.shares, acc.assetType, settings)
        : 0;
    const marketValue =
      acc.shares > 0
        ? Math.max(0, grossMarketValue - estimatedSellFee - estimatedSellTax)
        : 0;
    const unrealizedPnL = acc.shares > 0 ? marketValue - acc.totalCost : 0;
    const unrealizedPnLRate =
      acc.shares > 0 && acc.totalCost > 0 ? (unrealizedPnL / acc.totalCost) * 100 : 0;
    const capitalBase = acc.startOfYearCostBasis + acc.yearInvested;
    const totalReturn = acc.yearRealizedPnL + unrealizedPnL + acc.yearCashDividends;
    const roi = capitalBase > 0 ? (totalReturn / capitalBase) * 100 : 0;

    holdings.push({
      symbol: acc.symbol,
      name: acc.name,
      assetType: acc.assetType,
      shares: acc.shares,
      avgCost: acc.avgCost,
      totalCost: acc.totalCost,
      totalInvested: capitalBase,
      currentPrice,
      marketValue,
      estimatedSellFee,
      estimatedSellTax,
      unrealizedPnL,
      unrealizedPnLRate,
      realizedPnL: acc.yearRealizedPnL,
      cashDividends: acc.yearCashDividends,
      totalReturn,
      roi,
      lastTradePrice: acc.lastTradePrice,
    });

    summary.totalMarketValue += marketValue;
    summary.totalCostBasis += acc.totalCost;
    summary.totalInvested += capitalBase;
    summary.totalRealizedPnL += acc.yearRealizedPnL;
    summary.totalUnrealizedPnL += unrealizedPnL;
    summary.totalCashDividends += acc.yearCashDividends;
  }

  summary.totalReturn =
    summary.totalRealizedPnL + summary.totalUnrealizedPnL + summary.totalCashDividends;
  summary.totalROI =
    summary.totalInvested > 0 ? (summary.totalReturn / summary.totalInvested) * 100 : 0;

  holdings.sort((a, b) => {
    if (a.shares > 0 && b.shares === 0) return -1;
    if (a.shares === 0 && b.shares > 0) return 1;
    return b.marketValue - a.marketValue || a.symbol.localeCompare(b.symbol);
  });

  return {
    holdings,
    summary,
    computedTransactions: yearComputedTransactions,
  };
}

/**
 * Compute shares available to sell for a symbol on targetDate (inclusive of buys/dividends/other sells up to targetDate).
 */
export function getAvailableSharesOnDate(
  transactions: Transaction[],
  symbol: string,
  targetDate: string,
  excludeTxId?: string,
): number {
  const cleanSymbol = symbol.trim().toUpperCase();
  if (!cleanSymbol || !targetDate) return 0;

  const relevant = transactions
    .filter(
      (tx) =>
        tx.symbol.trim().toUpperCase() === cleanSymbol &&
        tx.id !== excludeTxId &&
        tx.date <= targetDate &&
        tx.type !== 'CASH_DIVIDEND',
    )
    .slice()
    .sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return TYPE_SORT_ORDER[a.type] - TYPE_SORT_ORDER[b.type];
    });

  let shares = 0;
  for (const tx of relevant) {
    if (tx.type === 'BUY' || tx.type === 'STOCK_DIVIDEND') {
      shares += tx.shares;
    } else if (tx.type === 'SELL') {
      shares = Math.max(0, shares - tx.shares);
    }
  }
  return shares;
}

/**
 * Validate that selling candidate.shares on candidate.date does not exceed held shares
 * on that date or cause any subsequent sell transaction to exceed held shares.
 */
export function validateSellTransaction(
  transactions: Transaction[],
  candidate: { id?: string; symbol: string; date: string; shares: number },
): {
  valid: boolean;
  availableOnDate: number;
  errorMessage?: string;
} {
  const cleanSymbol = candidate.symbol.trim().toUpperCase();
  if (!cleanSymbol || !candidate.date) {
    return { valid: true, availableOnDate: 0 };
  }

  const availableOnDate = getAvailableSharesOnDate(
    transactions,
    cleanSymbol,
    candidate.date,
    candidate.id,
  );

  if (candidate.shares > availableOnDate) {
    return {
      valid: false,
      availableOnDate,
      errorMessage: `賣出股數 (${candidate.shares.toLocaleString()} 股) 不得大於 ${candidate.date} 可賣持有股數 (${availableOnDate.toLocaleString()} 股)`,
    };
  }

  if (candidate.shares <= 0) {
    return { valid: true, availableOnDate };
  }

  const candidateTx: Transaction = {
    id: candidate.id || '__candidate_sell__',
    date: candidate.date,
    symbol: cleanSymbol,
    name: '',
    assetType: 'STOCK',
    type: 'SELL',
    price: 0,
    shares: candidate.shares,
    fee: 0,
    tax: 0,
    cashDividend: 0,
    note: '',
  };

  const timeline = transactions
    .filter(
      (tx) =>
        tx.symbol.trim().toUpperCase() === cleanSymbol &&
        tx.id !== candidate.id &&
        tx.type !== 'CASH_DIVIDEND',
    )
    .concat(candidateTx)
    .sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return TYPE_SORT_ORDER[a.type] - TYPE_SORT_ORDER[b.type];
    });

  let runningShares = 0;
  for (const tx of timeline) {
    if (tx.type === 'BUY' || tx.type === 'STOCK_DIVIDEND') {
      runningShares += tx.shares;
    } else if (tx.type === 'SELL') {
      if (tx.shares > runningShares) {
        return {
          valid: false,
          availableOnDate,
          errorMessage: `此筆賣出會導致後續 ${tx.date} 的賣出紀錄超出當時持有股數`,
        };
      }
      runningShares -= tx.shares;
    }
  }

  return { valid: true, availableOnDate };
}

/**
 * Compute realized sell P&L and net cash dividends strictly within a target year,
 * preserving Moving Average Cost basis accumulated from prior years.
 */
export function calculateRealizedByYear(
  transactions: Transaction[],
  year: string,
): YearRealizedResult {
  const yearEnd = `${year}-12-31`;
  const indexed = transactions
    .filter((tx) => tx.date && tx.date <= yearEnd)
    .map((tx, idx) => ({ tx, idx }));

  indexed.sort((a, b) => {
    const dateCmp = a.tx.date.localeCompare(b.tx.date);
    if (dateCmp !== 0) return dateCmp;
    const typeCmp = TYPE_SORT_ORDER[a.tx.type] - TYPE_SORT_ORDER[b.tx.type];
    if (typeCmp !== 0) return typeCmp;
    return a.idx - b.idx;
  });

  interface RealizedAcc {
    symbol: string;
    name: string;
    assetType: AssetType;
    shares: number;
    totalCost: number;
    avgCost: number;
    soldShares: number;
    sellCost: number;
    sellRevenue: number;
    realizedPnL: number;
    cashDividends: number;
  }

  const accMap = new Map<string, RealizedAcc>();
  let sellCount = 0;

  for (const { tx } of indexed) {
    const symbolKey = tx.symbol.trim().toUpperCase();
    let acc = accMap.get(symbolKey);
    if (!acc) {
      acc = {
        symbol: symbolKey,
        name: tx.name,
        assetType: tx.assetType,
        shares: 0,
        totalCost: 0,
        avgCost: 0,
        soldShares: 0,
        sellCost: 0,
        sellRevenue: 0,
        realizedPnL: 0,
        cashDividends: 0,
      };
      accMap.set(symbolKey, acc);
    } else {
      if (tx.name) acc.name = tx.name;
      acc.assetType = tx.assetType;
    }

    const inTargetYear = tx.date.startsWith(year);

    if (tx.type === 'BUY') {
      const buyCost = tx.price * tx.shares + tx.fee;
      acc.totalCost += buyCost;
      acc.shares += tx.shares;
      acc.avgCost = acc.shares > 0 ? acc.totalCost / acc.shares : 0;
    } else if (tx.type === 'STOCK_DIVIDEND') {
      acc.shares += tx.shares;
      acc.avgCost = acc.shares > 0 ? acc.totalCost / acc.shares : 0;
    } else if (tx.type === 'CASH_DIVIDEND') {
      if (inTargetYear) {
        acc.cashDividends += tx.cashDividend - tx.fee - tx.tax;
      }
    } else if (tx.type === 'SELL') {
      const sellRevenue = tx.price * tx.shares - tx.fee - tx.tax;
      const sellCost = acc.avgCost * tx.shares;
      const txRealizedPnL = sellRevenue - sellCost;

      const remainingShares = Math.max(0, acc.shares - tx.shares);
      if (remainingShares === 0) {
        acc.totalCost = 0;
        acc.avgCost = 0;
      } else {
        acc.totalCost = Math.max(0, acc.totalCost - sellCost);
        acc.avgCost = acc.totalCost / remainingShares;
      }
      acc.shares = remainingShares;

      if (inTargetYear) {
        sellCount += 1;
        acc.soldShares += tx.shares;
        acc.sellCost += sellCost;
        acc.sellRevenue += sellRevenue;
        acc.realizedPnL += txRealizedPnL;
      }
    }
  }

  const holdings: YearRealizedHolding[] = [];
  const summary: YearRealizedSummary = {
    year,
    totalSellCost: 0,
    totalSellRevenue: 0,
    totalRealizedPnL: 0,
    totalCashDividends: 0,
    totalHoldingCostBasis: 0,
    cashDividendYield: 0,
    totalRealizedReturn: 0,
    realizedROI: 0,
    sellCount,
  };

  for (const acc of accMap.values()) {
    summary.totalHoldingCostBasis += acc.totalCost;

    if (acc.soldShares <= 0 && acc.cashDividends === 0) {
      continue;
    }
    const realizedPnLRate =
      acc.sellCost > 0 ? (acc.realizedPnL / acc.sellCost) * 100 : 0;
    const holdingCostBasis = acc.totalCost;
    const cashDividendYield =
      holdingCostBasis > 0 ? (acc.cashDividends / holdingCostBasis) * 100 : 0;
    const totalRealizedReturn = acc.realizedPnL + acc.cashDividends;
    const yearCapitalBase = holdingCostBasis + acc.sellCost;
    const realizedROI =
      yearCapitalBase > 0 ? (totalRealizedReturn / yearCapitalBase) * 100 : 0;

    holdings.push({
      symbol: acc.symbol,
      name: acc.name,
      assetType: acc.assetType,
      soldShares: acc.soldShares,
      sellCost: acc.sellCost,
      sellRevenue: acc.sellRevenue,
      realizedPnL: acc.realizedPnL,
      realizedPnLRate,
      cashDividends: acc.cashDividends,
      holdingCostBasis,
      cashDividendYield,
      realizedROI,
      totalRealizedReturn,
    });

    summary.totalSellCost += acc.sellCost;
    summary.totalSellRevenue += acc.sellRevenue;
    summary.totalRealizedPnL += acc.realizedPnL;
    summary.totalCashDividends += acc.cashDividends;
  }

  summary.totalRealizedReturn =
    summary.totalRealizedPnL + summary.totalCashDividends;
  summary.cashDividendYield =
    summary.totalHoldingCostBasis > 0
      ? (summary.totalCashDividends / summary.totalHoldingCostBasis) * 100
      : 0;
  const totalYearCapitalBase =
    summary.totalHoldingCostBasis + summary.totalSellCost;
  summary.realizedROI =
    totalYearCapitalBase > 0
      ? (summary.totalRealizedReturn / totalYearCapitalBase) * 100
      : 0;

  holdings.sort(
    (a, b) =>
      b.totalRealizedReturn - a.totalRealizedReturn ||
      a.symbol.localeCompare(b.symbol),
  );

  return { holdings, summary };
}

/**
 * Verify that all SELL transactions for a symbol remain valid (never exceed running shares)
 * across the chronological timeline.
 */
export function validateSymbolTimeline(
  transactions: Transaction[],
  symbol: string,
): { valid: boolean; errorMessage?: string } {
  const cleanSymbol = symbol.trim().toUpperCase();
  if (!cleanSymbol) return { valid: true };

  const timeline = transactions
    .filter(
      (tx) =>
        tx.symbol.trim().toUpperCase() === cleanSymbol &&
        tx.type !== 'CASH_DIVIDEND',
    )
    .slice()
    .sort((a, b) => {
      const dateCmp = a.date.localeCompare(b.date);
      if (dateCmp !== 0) return dateCmp;
      return TYPE_SORT_ORDER[a.type] - TYPE_SORT_ORDER[b.type];
    });

  let runningShares = 0;
  for (const tx of timeline) {
    if (tx.type === 'BUY' || tx.type === 'STOCK_DIVIDEND') {
      runningShares += tx.shares;
    } else if (tx.type === 'SELL') {
      if (tx.shares > runningShares) {
        return {
          valid: false,
          errorMessage: `此變更會導致 ${tx.date} 的賣出紀錄超出當時持有股數`,
        };
      }
      runningShares -= tx.shares;
    }
  }

  return { valid: true };
}
