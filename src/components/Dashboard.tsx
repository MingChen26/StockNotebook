'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  Wallet,
  Coins,
  PiggyBank,
  Plus,
  Sparkles,
  ChevronRight,
  Eye,
  EyeOff,
  RefreshCw,
  Calendar,
} from 'lucide-react';
import { calculateRealizedByYear } from '@/lib/calculator';
import { useNotebook } from './Providers';
import {
  formatCurrency,
  formatPercent,
  formatSignedCurrency,
  getPnLBadgeClass,
  getPnLColorClass,
} from '@/lib/format';
import type { HoldingSummary } from '@/types/stock';

interface DashboardProps {
  onOpenAddModal: () => void;
  onSelectSymbol: (holding: HoldingSummary, year: string) => void;
}

export function Dashboard({ onOpenAddModal, onSelectSymbol }: DashboardProps) {
  const {
    db,
    allTransactions,
    portfolio,
    dividendsLoading,
    autoDividendCount,
    refreshDividends,
    effectiveMarketPrices,
    pricesLoading,
    refreshPrices,
    loadSampleData,
  } = useNotebook();
  const [showClosed, setShowClosed] = useState(false);
  const [selectedYear, setSelectedYear] = useState<string>('ALL');

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const tx of allTransactions) {
      if (tx.date && tx.date.length >= 4) {
        years.add(tx.date.slice(0, 4));
      }
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [allTransactions]);

  useEffect(() => {
    if (selectedYear !== 'ALL' && !availableYears.includes(selectedYear)) {
      setSelectedYear('ALL');
    }
  }, [availableYears, selectedYear]);

  const yearRealized = useMemo(
    () =>
      selectedYear === 'ALL'
        ? null
        : calculateRealizedByYear(allTransactions, selectedYear),
    [allTransactions, selectedYear],
  );

  const { summary, holdings } = portfolio;
  const isYearMode = selectedYear !== 'ALL';
  const recentYears = availableYears.slice(0, 4);
  const olderYears = availableYears.slice(4);
  const isOlderYearSelected = olderYears.includes(selectedYear);
  const visibleHoldings = showClosed
    ? holdings
    : holdings.filter((h) => h.shares > 0);

  if (db.transactions.length === 0) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
          <TrendingUp className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-bold text-slate-900">開始記錄您的第一筆投資交易</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
          支援買進、賣出、現金股利與股票股利。系統將自動依移動平均法計算持股成本、手續費、證交稅與真實總報酬率。
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onOpenAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            新增第一筆交易
          </button>
          <button
            type="button"
            onClick={loadSampleData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Sparkles className="h-4 w-4 text-amber-500" />
            載入範例資料
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Year / All Switcher */}
      <div className="sticky top-[61px] z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
          <Calendar className="h-4 w-4 text-slate-400" />
          <span>統計期間：</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedYear('ALL')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              selectedYear === 'ALL'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            全部
          </button>
          {recentYears.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setSelectedYear(y)}
              className={`tabular-nums rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                selectedYear === y
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              {y} 年
            </button>
          ))}
          {olderYears.length > 0 && (
            <select
              value={isOlderYearSelected ? selectedYear : ''}
              onChange={(e) => {
                if (e.target.value) setSelectedYear(e.target.value);
              }}
              aria-label="更早年份"
              className={`tabular-nums rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors focus:outline-none ${
                isOlderYearSelected
                  ? 'border-slate-900 bg-slate-900 text-white shadow-xs'
                  : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
              }`}
            >
              <option value="" disabled>
                更早年份
              </option>
              {olderYears.map((y) => (
                <option key={y} value={y} className="bg-white text-slate-900">
                  {y} 年
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {isYearMode && yearRealized ? (
        <>
          {/* Year Realized KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{selectedYear} 年已實現總收益</span>
                <TrendingUp className="h-4 w-4 text-slate-400" />
              </div>
              <div
                className={`tabular-nums mt-2 text-2xl font-bold ${getPnLColorClass(
                  yearRealized.summary.totalRealizedReturn,
                )}`}
              >
                {formatSignedCurrency(yearRealized.summary.totalRealizedReturn)}
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-xs">
                {yearRealized.summary.totalSellCost > 0 ? (
                  <span
                    className={`tabular-nums inline-flex items-center rounded-full border px-2 py-0.5 font-semibold ${getPnLBadgeClass(
                      yearRealized.summary.realizedROI,
                    )}`}
                  >
                    {selectedYear} 已實現報酬率{' '}
                    {formatPercent(yearRealized.summary.realizedROI)}
                  </span>
                ) : yearRealized.summary.totalCashDividends > 0 &&
                  yearRealized.summary.totalHoldingCostBasis > 0 ? (
                  <span
                    className={`tabular-nums inline-flex items-center rounded-full border px-2 py-0.5 font-semibold ${getPnLBadgeClass(
                      yearRealized.summary.cashDividendYield,
                    )}`}
                  >
                    {selectedYear} 現金殖利率{' '}
                    {formatPercent(yearRealized.summary.cashDividendYield)}
                  </span>
                ) : (
                  <span className="text-slate-500">含賣出價差與當年現金股利</span>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{selectedYear} 年已實現價差損益</span>
                <PiggyBank className="h-4 w-4 text-slate-400" />
              </div>
              <div
                className={`tabular-nums mt-2 text-2xl font-bold ${getPnLColorClass(
                  yearRealized.summary.totalRealizedPnL,
                )}`}
              >
                {formatSignedCurrency(yearRealized.summary.totalRealizedPnL)}
              </div>
              <div className="tabular-nums mt-1.5 text-xs text-slate-500">
                共 {yearRealized.summary.sellCount} 筆賣出成交
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{selectedYear} 年現金股利 (淨額)</span>
                <Coins className="h-4 w-4 text-slate-400" />
              </div>
              <div className="tabular-nums mt-2 text-2xl font-bold text-rose-600">
                NT$ {formatCurrency(yearRealized.summary.totalCashDividends)}
              </div>
              <div className="mt-1.5 text-xs text-slate-500">
                已扣除匯費與二代健保補充保費
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>{selectedYear} 年賣出淨收入</span>
                <Wallet className="h-4 w-4 text-slate-400" />
              </div>
              <div className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
                NT$ {formatCurrency(yearRealized.summary.totalSellRevenue)}
              </div>
              <div className="tabular-nums mt-1.5 text-xs text-slate-500">
                賣出成本：NT$ {formatCurrency(yearRealized.summary.totalSellCost)}
              </div>
            </div>
          </div>

          {/* Year Realized Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {selectedYear} 年已實現損益明細
                </h2>
                <p className="text-xs text-slate-500">
                  僅列出 {selectedYear} 年度已賣出實現損益與現金股利；點擊列可檢視該年交易明細
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-3">標的</th>
                    <th className="px-4 py-3 text-right">賣出股數</th>
                    <th className="px-4 py-3 text-right">賣出成本</th>
                    <th className="px-4 py-3 text-right">賣出淨收入</th>
                    <th className="px-4 py-3 text-right">已實現價差損益</th>
                    <th className="px-4 py-3 text-right">當年現金股利</th>
                    <th className="px-4 py-3 text-right">已實現總收益</th>
                    <th className="w-8 px-2 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {yearRealized.holdings.map((rh) => {
                    const matchedHolding = holdings.find((h) => h.symbol === rh.symbol);
                    return (
                      <tr
                        key={rh.symbol}
                        onClick={() => {
                          if (matchedHolding) {
                            onSelectSymbol(matchedHolding, selectedYear);
                          }
                        }}
                        className="cursor-pointer transition-colors hover:bg-slate-50"
                      >
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{rh.symbol}</span>
                            <span className="text-slate-600">{rh.name || '-'}</span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                              {rh.assetType === 'STOCK'
                                ? '個股'
                                : rh.assetType === 'ETF'
                                  ? 'ETF'
                                  : '債券ETF'}
                            </span>
                          </div>
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-right font-medium text-slate-900">
                          {rh.soldShares > 0 ? formatCurrency(rh.soldShares) : '-'}
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-right text-slate-700">
                          {rh.sellCost > 0 ? formatCurrency(rh.sellCost) : '-'}
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-right text-slate-900">
                          {rh.sellRevenue > 0 ? formatCurrency(rh.sellRevenue) : '-'}
                        </td>
                        <td
                          className={`tabular-nums px-4 py-3.5 text-right font-semibold ${getPnLColorClass(
                            rh.realizedPnL,
                          )}`}
                        >
                          <div>{formatSignedCurrency(rh.realizedPnL)}</div>
                          {rh.sellCost > 0 && (
                            <div className="text-[11px] font-medium">
                              {formatPercent(rh.realizedPnLRate)}
                            </div>
                          )}
                        </td>
                        <td className="tabular-nums px-4 py-3.5 text-right font-medium text-rose-600">
                          <div>{formatCurrency(rh.cashDividends)}</div>
                          {rh.sellCost === 0 &&
                            rh.cashDividends > 0 &&
                            rh.holdingCostBasis > 0 && (
                              <div className="text-[11px] font-medium text-rose-500">
                                殖利率 {formatPercent(rh.cashDividendYield)}
                              </div>
                            )}
                        </td>
                        <td
                          className={`tabular-nums px-4 py-3.5 text-right font-bold ${getPnLColorClass(
                            rh.totalRealizedReturn,
                          )}`}
                        >
                          {formatSignedCurrency(rh.totalRealizedReturn)}
                        </td>
                        <td className="px-2 py-3.5 text-slate-400">
                          <ChevronRight className="h-4 w-4" />
                        </td>
                      </tr>
                    );
                  })}

                  {yearRealized.holdings.length === 0 && (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-8 text-center text-sm text-slate-500"
                      >
                        {selectedYear} 年尚無已實現賣出或現金股利紀錄。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Current Holdings (現股) KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>總資產市值</span>
                <Wallet className="h-4 w-4 text-slate-400" />
              </div>
              <div className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
                NT$ {formatCurrency(summary.totalMarketValue)}
              </div>
              <div className="tabular-nums mt-1.5 text-xs text-slate-500">
                目前持股成本：NT$ {formatCurrency(summary.totalCostBasis)}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>總收益 (含息與已實現)</span>
                <TrendingUp className="h-4 w-4 text-slate-400" />
              </div>
              <div
                className={`tabular-nums mt-2 text-2xl font-bold ${getPnLColorClass(
                  summary.totalReturn,
                )}`}
              >
                {formatSignedCurrency(summary.totalReturn)}
              </div>
              <div className="mt-1.5 flex items-center gap-2 text-xs">
                <span
                  className={`tabular-nums inline-flex items-center rounded-full border px-2 py-0.5 font-semibold ${getPnLBadgeClass(
                    summary.totalROI,
                  )}`}
                >
                  總報酬率 {formatPercent(summary.totalROI)}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>價差損益</span>
                <PiggyBank className="h-4 w-4 text-slate-400" />
              </div>
              <div
                className={`tabular-nums mt-2 text-2xl font-bold ${getPnLColorClass(
                  summary.totalUnrealizedPnL,
                )}`}
              >
                {formatSignedCurrency(summary.totalUnrealizedPnL)}
              </div>
              <div className="tabular-nums mt-1.5 text-xs text-slate-500">
                未實現 / 已實現：
                <span className={`font-semibold ${getPnLColorClass(summary.totalRealizedPnL)}`}>
                  {' '}
                  {formatSignedCurrency(summary.totalRealizedPnL)}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>累計現金股利 (淨額)</span>
                <Coins className="h-4 w-4 text-slate-400" />
              </div>
              <div className="tabular-nums mt-2 text-2xl font-bold text-rose-600">
                NT$ {formatCurrency(summary.totalCashDividends)}
              </div>
              <div className="tabular-nums mt-1.5 text-xs text-slate-500">
                累計投入本金：NT$ {formatCurrency(summary.totalInvested)}
              </div>
            </div>
          </div>

          {/* Holdings Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">持股分佈明細</h2>
                <p className="text-xs text-slate-500">
                  現價由系統自動取得最新市價；點擊列可檢視單一標的完整交易明細
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void refreshPrices()}
                  disabled={pricesLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-60"
                  title="點擊向證交所/櫃買中心查詢最新成交價"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-blue-600 ${pricesLoading ? 'animate-spin' : ''}`}
                  />
                  {pricesLoading ? '更新現價中...' : '更新即時現價'}
                </button>
                <button
                  type="button"
                  onClick={() => void refreshDividends()}
                  disabled={dividendsLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                  title="點擊重新向網路查詢最新除權息資料"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-amber-600 ${dividendsLoading ? 'animate-spin' : ''}`}
                  />
                  {dividendsLoading
                    ? '自動股利更新中...'
                    : `已自動計算 ${autoDividendCount} 筆股利`}
                </button>
                <button
                  type="button"
                  onClick={() => setShowClosed((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {showClosed ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      隱藏已清倉標的
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      顯示已清倉標的 ({holdings.filter((h) => h.shares === 0).length})
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-3">標的</th>
                    <th className="px-4 py-3 text-right">持有股數</th>
                    <th className="px-4 py-3 text-right">平均成本</th>
                    <th className="px-4 py-3 text-right">現價</th>
                    <th className="px-4 py-3 text-right">剩餘市值</th>
                    <th className="px-4 py-3 text-right">未實現損益</th>
                    <th className="px-4 py-3 text-right">已實現損益</th>
                    <th className="px-4 py-3 text-right">累計股利</th>
                    <th className="px-4 py-3 text-right">總報酬率</th>
                    <th className="w-8 px-2 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleHoldings.map((h) => (
                    <tr
                      key={h.symbol}
                      onClick={() => onSelectSymbol(h, selectedYear)}
                      className="cursor-pointer transition-colors hover:bg-slate-50"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900">{h.symbol}</span>
                          <span className="text-slate-600">{h.name || '-'}</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            {h.assetType === 'STOCK'
                              ? '個股'
                              : h.assetType === 'ETF'
                                ? 'ETF'
                                : '債券ETF'}
                          </span>
                        </div>
                      </td>
                      <td className="tabular-nums px-4 py-3.5 text-right font-medium text-slate-900">
                        {formatCurrency(h.shares)}
                      </td>
                      <td className="tabular-nums px-4 py-3.5 text-right text-slate-700">
                        {h.shares > 0 ? formatCurrency(h.avgCost, 2) : '-'}
                      </td>
                      <td className="tabular-nums px-4 py-3.5 text-right font-medium text-slate-900">
                        {(effectiveMarketPrices[h.symbol] ?? h.currentPrice) > 0
                          ? formatCurrency(effectiveMarketPrices[h.symbol] ?? h.currentPrice, 2)
                          : '-'}
                      </td>
                      <td
                        className="tabular-nums px-4 py-3.5 text-right font-semibold text-slate-900"
                        title={
                          h.shares > 0
                            ? `已預扣估計賣出費用：手續費 ${formatCurrency(h.estimatedSellFee)} 元 + 證交稅 ${formatCurrency(h.estimatedSellTax)} 元`
                            : undefined
                        }
                      >
                        {formatCurrency(h.marketValue)}
                      </td>
                      <td
                        className={`tabular-nums px-4 py-3.5 text-right font-semibold ${getPnLColorClass(
                          h.unrealizedPnL,
                        )}`}
                      >
                        <div>{formatSignedCurrency(h.unrealizedPnL)}</div>
                        {h.shares > 0 && (
                          <div className="text-[11px] font-medium">
                            {formatPercent(h.unrealizedPnLRate)}
                          </div>
                        )}
                      </td>
                      <td
                        className={`tabular-nums px-4 py-3.5 text-right font-medium ${getPnLColorClass(
                          h.realizedPnL,
                        )}`}
                      >
                        {formatSignedCurrency(h.realizedPnL)}
                      </td>
                      <td className="tabular-nums px-4 py-3.5 text-right font-medium text-rose-600">
                        {formatCurrency(h.cashDividends)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <span
                          className={`tabular-nums inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${getPnLBadgeClass(
                            h.roi,
                          )}`}
                        >
                          {formatPercent(h.roi)}
                        </span>
                      </td>
                      <td className="px-2 py-3.5 text-slate-400">
                        <ChevronRight className="h-4 w-4" />
                      </td>
                    </tr>
                  ))}

                  {visibleHoldings.length === 0 && (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-sm text-slate-500">
                        目前沒有持有中的標的，可點擊右上角「顯示已清倉標的」查看歷史部位。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
