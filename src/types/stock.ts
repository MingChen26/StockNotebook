export type AssetType = 'STOCK' | 'ETF' | 'BOND_ETF';

export type TransactionType = 'BUY' | 'SELL' | 'CASH_DIVIDEND' | 'STOCK_DIVIDEND';

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  symbol: string;
  name: string;
  assetType: AssetType;
  type: TransactionType;
  price: number;
  shares: number;
  fee: number;
  tax: number;
  cashDividend: number;
  note: string;
}

export interface Settings {
  defaultFeeRate: number;
  feeDiscount: number;
  minFee: number;
  oddLotMinFee: number;
  stockTaxRate: number;
  etfTaxRate: number;
  bondEtfTaxRate: number;
}

export interface StockNotebookDB {
  version: number;
  updatedAt: string;
  transactions: Transaction[];
  settings: Settings;
  marketPrices: Record<string, number>;
}

export interface ComputedTransaction extends Transaction {
  netCashFlow: number;
  realizedPnL: number | null;
  avgCostAfter: number;
  sharesAfter: number;
}

export interface HoldingSummary {
  symbol: string;
  name: string;
  assetType: AssetType;
  shares: number;
  avgCost: number;
  totalCost: number;
  totalInvested: number;
  currentPrice: number;
  marketValue: number;
  estimatedSellFee: number;
  estimatedSellTax: number;
  unrealizedPnL: number;
  unrealizedPnLRate: number;
  realizedPnL: number;
  cashDividends: number;
  totalReturn: number;
  roi: number;
  lastTradePrice: number;
}

export interface PortfolioSummary {
  totalMarketValue: number;
  totalCostBasis: number;
  totalInvested: number;
  totalRealizedPnL: number;
  totalUnrealizedPnL: number;
  totalCashDividends: number;
  totalReturn: number;
  totalROI: number;
}

export interface PortfolioResult {
  holdings: HoldingSummary[];
  summary: PortfolioSummary;
  computedTransactions: ComputedTransaction[];
}

export interface YearRealizedHolding {
  symbol: string;
  name: string;
  assetType: AssetType;
  soldShares: number;
  sellCost: number;
  sellRevenue: number;
  realizedPnL: number;
  realizedPnLRate: number;
  cashDividends: number;
  holdingCostBasis: number;
  cashDividendYield: number;
  realizedROI: number;
  totalRealizedReturn: number;
}

export interface YearRealizedSummary {
  year: string;
  totalSellCost: number;
  totalSellRevenue: number;
  totalRealizedPnL: number;
  totalCashDividends: number;
  totalHoldingCostBasis: number;
  cashDividendYield: number;
  totalRealizedReturn: number;
  realizedROI: number;
  sellCount: number;
}

export interface YearRealizedResult {
  holdings: YearRealizedHolding[];
  summary: YearRealizedSummary;
}
