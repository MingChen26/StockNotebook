'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { X, Check, RefreshCw, Sparkles, AlertCircle } from 'lucide-react';
import {
  calculateCashDividendEstimate,
  calculateStockDividendShares,
  getHeldSharesOnDate,
} from '@/lib/calculator';
import { formatCurrency } from '@/lib/format';
import type { DividendEvent } from '@/lib/twStockApi';
import { useNotebook } from './Providers';
import type { AssetType, Transaction } from '@/types/stock';

interface AutoDividendModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface CandidateDividend {
  key: string;
  symbol: string;
  name: string;
  assetType: AssetType;
  type: 'CASH_DIVIDEND' | 'STOCK_DIVIDEND';
  exDividendDate: string;
  paymentDate: string;
  heldShares: number;
  perShare: number;
  cashDividend: number;
  fee: number;
  tax: number;
  shares: number;
  note: string;
  selected: boolean;
}

function isDuplicateDividend(
  existing: Transaction[],
  symbol: string,
  type: 'CASH_DIVIDEND' | 'STOCK_DIVIDEND',
  exDate: string,
  payDate: string,
): boolean {
  const exMs = new Date(exDate).getTime();
  const payMs = new Date(payDate || exDate).getTime();
  const windowMs = 45 * 24 * 60 * 60 * 1000;

  return existing.some((tx) => {
    if (tx.symbol.trim().toUpperCase() !== symbol || tx.type !== type) {
      return false;
    }
    const txMs = new Date(tx.date).getTime();
    if (!Number.isFinite(txMs)) return false;
    return (
      (Number.isFinite(exMs) && Math.abs(txMs - exMs) <= windowMs) ||
      (Number.isFinite(payMs) && Math.abs(txMs - payMs) <= windowMs)
    );
  });
}

export function AutoDividendModal({ isOpen, onClose }: AutoDividendModalProps) {
  const { db, addTransaction } = useNotebook();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<CandidateDividend[]>([]);

  const scanDividends = async () => {
    setLoading(true);
    setError(null);
    try {
      const symbolMeta = new Map<string, { name: string; assetType: AssetType }>();
      for (const tx of db.transactions) {
        if (tx.type === 'BUY') {
          const sym = tx.symbol.trim().toUpperCase();
          if (sym) {
            symbolMeta.set(sym, { name: tx.name, assetType: tx.assetType });
          }
        }
      }

      const symbols = Array.from(symbolMeta.keys());
      if (symbols.length === 0) {
        setCandidates([]);
        setLoading(false);
        return;
      }

      const results = await Promise.all(
        symbols.map(async (sym) => {
          try {
            const res = await fetch(`/api/stock/dividends?symbol=${encodeURIComponent(sym)}`);
            if (!res.ok) return { sym, dividends: [] as DividendEvent[] };
            const json = (await res.json()) as { dividends?: DividendEvent[] };
            return { sym, dividends: json.dividends ?? [] };
          } catch {
            return { sym, dividends: [] as DividendEvent[] };
          }
        }),
      );

      const discovered: CandidateDividend[] = [];

      for (const { sym, dividends } of results) {
        const meta = symbolMeta.get(sym)!;
        for (const ev of dividends) {
          const held = getHeldSharesOnDate(db.transactions, sym, ev.exDividendDate);
          if (held <= 0) continue;

          if (
            ev.cashDividendPerShare > 0 &&
            !isDuplicateDividend(
              db.transactions,
              sym,
              'CASH_DIVIDEND',
              ev.exDividendDate,
              ev.paymentDate,
            )
          ) {
            const est = calculateCashDividendEstimate(ev.cashDividendPerShare, held);
            if (est.grossDividend > 0) {
              discovered.push({
                key: `${sym}-CASH-${ev.exDividendDate}`,
                symbol: sym,
                name: meta.name,
                assetType: meta.assetType,
                type: 'CASH_DIVIDEND',
                exDividendDate: ev.exDividendDate,
                paymentDate: ev.paymentDate || ev.exDividendDate,
                heldShares: held,
                perShare: ev.cashDividendPerShare,
                cashDividend: est.grossDividend,
                fee: est.remitFee,
                tax: est.nhiTax,
                shares: 0,
                note: `${ev.year} 現金股利 (除息 ${ev.exDividendDate}，每股 ${ev.cashDividendPerShare} 元)`,
                selected: true,
              });
            }
          }

          if (
            ev.stockDividendPerShare > 0 &&
            !isDuplicateDividend(
              db.transactions,
              sym,
              'STOCK_DIVIDEND',
              ev.exDividendDate,
              ev.exDividendDate,
            )
          ) {
            const stockShares = calculateStockDividendShares(ev.stockDividendPerShare, held);
            if (stockShares > 0) {
              discovered.push({
                key: `${sym}-STOCK-${ev.exDividendDate}`,
                symbol: sym,
                name: meta.name,
                assetType: meta.assetType,
                type: 'STOCK_DIVIDEND',
                exDividendDate: ev.exDividendDate,
                paymentDate: ev.exDividendDate,
                heldShares: held,
                perShare: ev.stockDividendPerShare,
                cashDividend: 0,
                fee: 0,
                tax: 0,
                shares: stockShares,
                note: `${ev.year} 股票股利 (除權 ${ev.exDividendDate}，每股 ${ev.stockDividendPerShare} 元)`,
                selected: true,
              });
            }
          }
        }
      }

      discovered.sort((a, b) => b.exDividendDate.localeCompare(a.exDividendDate));
      setCandidates(discovered);
    } catch (err) {
      setError(err instanceof Error ? err.message : '查詢網路股利資料失敗');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void scanDividends();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const selectedCount = candidates.filter((c) => c.selected).length;

  const toggleSelect = (key: string) => {
    setCandidates((prev) =>
      prev.map((item) =>
        item.key === key ? { ...item, selected: !item.selected } : item,
      ),
    );
  };

  const handleImport = () => {
    for (const item of candidates) {
      if (!item.selected) continue;
      addTransaction({
        date: item.type === 'CASH_DIVIDEND' ? item.paymentDate : item.exDividendDate,
        symbol: item.symbol,
        name: item.name,
        assetType: item.assetType,
        type: item.type,
        price: 0,
        shares: item.shares,
        fee: item.fee,
        tax: item.tax,
        cashDividend: item.cashDividend,
        note: item.note,
      });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                自動試算網路股利 (現金 & 股票股利)
              </h3>
              <p className="text-xs text-slate-500">
                依各標的除權息日當時持有股數自動計算，並過濾已登錄的紀錄
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-auto p-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-sm text-slate-500">
              <RefreshCw className="mb-3 h-7 w-7 animate-spin text-blue-600" />
              正在從網路取得各標的歷年除權息資料並試算中...
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
              <AlertCircle className="h-5 w-5 shrink-0" />
              {error}
            </div>
          ) : candidates.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-600">
              目前沒有偵測到尚未登錄的除權息紀錄（僅會試算除權息日前已有買進持股的標的）。
            </div>
          ) : (
            <table className="w-full min-w-[740px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="pb-2.5 pr-3">匯入</th>
                  <th className="pb-2.5">標的</th>
                  <th className="pb-2.5">類型</th>
                  <th className="pb-2.5">除權息日</th>
                  <th className="pb-2.5 text-right">當時持股</th>
                  <th className="pb-2.5 text-right">每股配發</th>
                  <th className="pb-2.5 text-right">試算結果</th>
                  <th className="pb-2.5 text-right">預扣稅費</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidates.map((item) => (
                  <tr
                    key={item.key}
                    onClick={() => toggleSelect(item.key)}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <td className="py-3 pr-3">
                      <input
                        type="checkbox"
                        checked={item.selected}
                        onChange={() => toggleSelect(item.key)}
                        onClick={(e) => e.stopPropagation()}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                    </td>
                    <td className="py-3 font-medium text-slate-900">
                      <span className="font-bold">{item.symbol}</span>{' '}
                      <span className="text-slate-600">{item.name}</span>
                    </td>
                    <td className="py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${
                          item.type === 'CASH_DIVIDEND'
                            ? 'border-amber-200 bg-amber-50 text-amber-700'
                            : 'border-blue-200 bg-blue-50 text-blue-700'
                        }`}
                      >
                        {item.type === 'CASH_DIVIDEND' ? '現金股利' : '股票股利'}
                      </span>
                    </td>
                    <td className="tabular-nums py-3 text-slate-700">
                      {item.exDividendDate}
                    </td>
                    <td className="tabular-nums py-3 text-right text-slate-700">
                      {formatCurrency(item.heldShares)} 股
                    </td>
                    <td className="tabular-nums py-3 text-right text-slate-700">
                      {item.perShare} 元
                    </td>
                    <td className="tabular-nums py-3 text-right font-bold text-slate-900">
                      {item.type === 'CASH_DIVIDEND'
                        ? `NT$ ${formatCurrency(item.cashDividend)}`
                        : `+${formatCurrency(item.shares)} 股`}
                    </td>
                    <td className="tabular-nums py-3 text-right text-xs text-slate-500">
                      {item.type === 'CASH_DIVIDEND'
                        ? `匯費 ${item.fee} / 健保 ${item.tax}`
                        : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={() => void scanDividends()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            重新掃描
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              關閉
            </button>
            <button
              type="button"
              onClick={handleImport}
              disabled={loading || selectedCount === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              匯入已勾選紀錄 ({selectedCount})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
