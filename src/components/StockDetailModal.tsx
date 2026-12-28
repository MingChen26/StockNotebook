'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { calculateRealizedByYear, isAutoDividendId } from '@/lib/calculator';
import { useNotebook } from './Providers';
import {
  formatCurrency,
  formatPercent,
  formatSignedCurrency,
  getPnLColorClass,
} from '@/lib/format';
import type { HoldingSummary, TransactionType } from '@/types/stock';

interface StockDetailModalProps {
  holding: HoldingSummary | null;
  selectedYear?: string;
  onClose: () => void;
}

const TYPE_LABEL: Record<TransactionType, string> = {
  BUY: '買進',
  SELL: '賣出',
  CASH_DIVIDEND: '現金股利',
  STOCK_DIVIDEND: '股票股利',
};

export function StockDetailModal({
  holding,
  selectedYear = 'ALL',
  onClose,
}: StockDetailModalProps) {
  const { allTransactions, portfolio } = useNotebook();
  const [showAllYears, setShowAllYears] = useState(false);

  useEffect(() => {
    setShowAllYears(selectedYear === 'ALL');
  }, [holding?.symbol, selectedYear]);

  const isFilteredByYear = selectedYear !== 'ALL' && !showAllYears;

  const yearRealizedHolding = useMemo(() => {
    if (!holding || !isFilteredByYear) return null;
    const result = calculateRealizedByYear(allTransactions, selectedYear);
    return (
      result.holdings.find((item) => item.symbol === holding.symbol) ?? {
        soldShares: 0,
        sellCost: 0,
        sellRevenue: 0,
        realizedPnL: 0,
        cashDividends: 0,
        holdingCostBasis: 0,
        cashDividendYield: 0,
        totalRealizedReturn: 0,
      }
    );
  }, [allTransactions, holding, isFilteredByYear, selectedYear]);

  if (!holding) return null;

  const txs = portfolio.computedTransactions
    .filter(
      (tx) =>
        tx.symbol === holding.symbol &&
        (!isFilteredByYear || tx.date.startsWith(selectedYear)),
    )
    .slice()
    .reverse();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              {holding.symbol} {holding.name} — 個股損益明細
              {isFilteredByYear && (
                <span className="ml-2 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                  {selectedYear} 年
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500">
              移動平均成本追蹤與單筆交易現金流
            </p>
          </div>
          <div className="flex items-center gap-2">
            {selectedYear !== 'ALL' && (
              <button
                type="button"
                onClick={() => setShowAllYears((prev) => !prev)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                {showAllYears ? `僅看 ${selectedYear} 年明細` : '查看全部年度明細'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 border-b border-slate-200 bg-slate-50 px-6 py-4 sm:grid-cols-4">
          {isFilteredByYear && yearRealizedHolding ? (
            <>
              <div>
                <div className="text-xs text-slate-500">{selectedYear} 賣出股數 / 成本</div>
                <div className="tabular-nums mt-0.5 text-sm font-bold text-slate-900">
                  {yearRealizedHolding.soldShares > 0
                    ? `${formatCurrency(yearRealizedHolding.soldShares)} 股 / ${formatCurrency(yearRealizedHolding.sellCost)}`
                    : '-'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">{selectedYear} 賣出淨收入 / 現金股利</div>
                <div className="tabular-nums mt-0.5 text-sm font-bold text-slate-900">
                  {yearRealizedHolding.sellRevenue > 0
                    ? formatCurrency(yearRealizedHolding.sellRevenue)
                    : '-'}
                  <span className="text-slate-400"> / </span>
                  <span className="text-rose-600">
                    {formatCurrency(yearRealizedHolding.cashDividends)}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">{selectedYear} 已實現 / 未實現損益</div>
                <div className="tabular-nums mt-0.5 text-sm font-bold">
                  <span className={getPnLColorClass(yearRealizedHolding.realizedPnL)}>
                    {formatSignedCurrency(yearRealizedHolding.realizedPnL)}
                  </span>
                  <span className="text-slate-400"> / </span>
                  <span className="text-slate-400">-</span>
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">
                  {selectedYear} 總收益 (含息)
                  {yearRealizedHolding.sellCost > 0
                    ? ' / 報酬率'
                    : yearRealizedHolding.cashDividends > 0 &&
                        yearRealizedHolding.holdingCostBasis > 0
                      ? ' / 現金殖利率'
                      : ''}
                </div>
                <div
                  className={`tabular-nums mt-0.5 text-sm font-bold ${getPnLColorClass(
                    yearRealizedHolding.totalRealizedReturn,
                  )}`}
                >
                  {formatSignedCurrency(yearRealizedHolding.totalRealizedReturn)}
                  {yearRealizedHolding.sellCost > 0
                    ? ` (${formatPercent(
                        (yearRealizedHolding.totalRealizedReturn / yearRealizedHolding.sellCost) *
                          100,
                      )})`
                    : yearRealizedHolding.cashDividends > 0 &&
                        yearRealizedHolding.holdingCostBasis > 0
                      ? ` (${formatPercent(yearRealizedHolding.cashDividendYield)})`
                      : ''}
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <div className="text-xs text-slate-500">持有股數 / 均價</div>
                <div className="tabular-nums mt-0.5 text-sm font-bold text-slate-900">
                  {formatCurrency(holding.shares)} 股 / {formatCurrency(holding.avgCost, 2)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">剩餘市值 / 成本</div>
                <div className="tabular-nums mt-0.5 text-sm font-bold text-slate-900">
                  {formatCurrency(holding.marketValue)} / {formatCurrency(holding.totalCost)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">已實現 / 未實現損益</div>
                <div className="tabular-nums mt-0.5 text-sm font-bold">
                  <span className={getPnLColorClass(holding.realizedPnL)}>
                    {formatSignedCurrency(holding.realizedPnL)}
                  </span>
                  <span className="text-slate-400"> / </span>
                  <span className={getPnLColorClass(holding.unrealizedPnL)}>
                    {formatSignedCurrency(holding.unrealizedPnL)}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">總收益 (含息) / 報酬率</div>
                <div
                  className={`tabular-nums mt-0.5 text-sm font-bold ${getPnLColorClass(
                    holding.totalReturn,
                  )}`}
                >
                  {formatSignedCurrency(holding.totalReturn)} ({formatPercent(holding.roi)})
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex-1 overflow-auto p-6">
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="pb-2.5">日期</th>
                <th className="pb-2.5">類型</th>
                <th className="pb-2.5 text-right">單價</th>
                <th className="pb-2.5 text-right">股數</th>
                <th className="pb-2.5 text-right">手續費/匯費</th>
                <th className="pb-2.5 text-right">稅/補充保費</th>
                <th className="pb-2.5 text-right">淨現金流</th>
                <th className="pb-2.5 text-right">交易後均價</th>
                <th className="pb-2.5 text-right">已實現損益</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {txs.map((tx) => (
                <tr key={tx.id}>
                  <td className="tabular-nums py-2.5 text-slate-700">{tx.date}</td>
                  <td className="py-2.5 font-medium text-slate-900">
                    {TYPE_LABEL[tx.type]}
                    {isAutoDividendId(tx.id) && (
                      <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        自動
                      </span>
                    )}
                  </td>
                  <td className="tabular-nums py-2.5 text-right text-slate-700">
                    {tx.price > 0 ? formatCurrency(tx.price, 2) : '-'}
                  </td>
                  <td className="tabular-nums py-2.5 text-right text-slate-700">
                    {tx.shares > 0 ? formatCurrency(tx.shares) : '-'}
                  </td>
                  <td className="tabular-nums py-2.5 text-right text-slate-600">
                    {formatCurrency(tx.fee)}
                  </td>
                  <td className="tabular-nums py-2.5 text-right text-slate-600">
                    {formatCurrency(tx.tax)}
                  </td>
                  <td
                    className={`tabular-nums py-2.5 text-right font-semibold ${getPnLColorClass(
                      tx.netCashFlow,
                    )}`}
                  >
                    {formatSignedCurrency(tx.netCashFlow)}
                  </td>
                  <td className="tabular-nums py-2.5 text-right text-slate-700">
                    {tx.sharesAfter > 0 ? formatCurrency(tx.avgCostAfter, 2) : '-'}
                  </td>
                  <td
                    className={`tabular-nums py-2.5 text-right font-semibold ${
                      tx.realizedPnL !== null ? getPnLColorClass(tx.realizedPnL) : 'text-slate-400'
                    }`}
                  >
                    {tx.realizedPnL !== null ? formatSignedCurrency(tx.realizedPnL) : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
