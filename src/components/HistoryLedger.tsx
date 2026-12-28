'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Search,
  Download,
  Upload,
  Pencil,
  Trash2,
  FileJson,
  FileSpreadsheet,
} from 'lucide-react';
import { isAutoDividendId, validateSymbolTimeline } from '@/lib/calculator';
import {
  exportTransactionsToCsv,
  parseDatabaseJson,
  parseTransactionsFromCsv,
} from '@/lib/csv';
import { formatCurrency, formatSignedCurrency, getPnLColorClass } from '@/lib/format';
import { useNotebook } from './Providers';
import type { ComputedTransaction, Transaction, TransactionType } from '@/types/stock';

interface HistoryLedgerProps {
  onEditTransaction: (tx: Transaction) => void;
}

const TYPE_BADGE: Record<TransactionType, { label: string; className: string }> = {
  BUY: { label: '買進', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  SELL: { label: '賣出', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  CASH_DIVIDEND: {
    label: '現金股利',
    className: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  STOCK_DIVIDEND: {
    label: '股票股利',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
};

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function HistoryLedger({ onEditTransaction }: HistoryLedgerProps) {
  const { db, allTransactions, portfolio, deleteTransaction, importData } = useNotebook();
  const [keyword, setKeyword] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const tx of db.transactions) {
      if (tx.date && tx.date.length >= 4) {
        years.add(tx.date.slice(0, 4));
      }
    }
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [db.transactions]);

  const filteredTransactions = useMemo(() => {
    const q = keyword.trim().toUpperCase();
    return portfolio.computedTransactions
      .slice()
      .reverse()
      .filter((tx) => {
        if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
        if (yearFilter !== 'ALL' && !tx.date.startsWith(yearFilter)) return false;
        if (q) {
          const hit =
            tx.symbol.toUpperCase().includes(q) ||
            tx.name.toUpperCase().includes(q) ||
            tx.note.toUpperCase().includes(q);
          if (!hit) return false;
        }
        return true;
      });
  }, [keyword, portfolio.computedTransactions, typeFilter, yearFilter]);

  const handleExportCsv = () => {
    const csv = exportTransactionsToCsv(db.transactions);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`stock_notebook_${stamp}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const handleExportJson = () => {
    const json = JSON.stringify(db, null, 2);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`stock_notebook_backup_${stamp}.json`, json, 'application/json');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = parseDatabaseJson(text);
        importData(parsed, 'merge');
        setImportFeedback({
          kind: 'success',
          message: `已成功匯入並合併 ${parsed.transactions.length} 筆 JSON 交易紀錄`,
        });
      } else {
        const parsedTxs = parseTransactionsFromCsv(text, db.settings);
        importData({ transactions: parsedTxs }, 'merge');
        setImportFeedback({
          kind: 'success',
          message: `已成功匯入並合併 ${parsedTxs.length} 筆 CSV 交易紀錄`,
        });
      }
    } catch (err) {
      setImportFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : '匯入檔案失敗',
      });
    }
  };

  const renderAmountCell = (tx: ComputedTransaction) => {
    if (tx.type === 'CASH_DIVIDEND') {
      return `股利 ${formatCurrency(tx.cashDividend)}`;
    }
    if (tx.type === 'STOCK_DIVIDEND') {
      return `+${formatCurrency(tx.shares)} 股`;
    }
    return `${formatCurrency(tx.price, 2)} × ${formatCurrency(tx.shares)}`;
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜尋代號、名稱、備註..."
              className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-blue-500 focus:outline-none"
          >
            <option value="ALL">全部類型</option>
            <option value="BUY">買進</option>
            <option value="SELL">賣出</option>
            <option value="CASH_DIVIDEND">現金股利</option>
            <option value="STOCK_DIVIDEND">股票股利</option>
          </select>

          <select
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 focus:border-blue-500 focus:outline-none"
          >
            <option value="ALL">全部年份</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y} 年
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.json"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" />
            匯入 CSV / JSON
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={db.transactions.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            匯出 CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={db.transactions.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <FileJson className="h-3.5 w-3.5" />
            匯出 JSON
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={db.transactions.length === 0}
            className="hidden"
            aria-hidden="true"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {importFeedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm ${
            importFeedback.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <span>{importFeedback.message}</span>
          <button
            type="button"
            onClick={() => setImportFeedback(null)}
            className="text-xs font-semibold underline"
          >
            關閉
          </button>
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">日期</th>
                <th className="px-4 py-3">標的</th>
                <th className="px-4 py-3">類型</th>
                <th className="px-4 py-3 text-right">明細</th>
                <th className="px-4 py-3 text-right">手續費/匯費</th>
                <th className="px-4 py-3 text-right">稅/補充保費</th>
                <th className="px-4 py-3 text-right">淨現金流</th>
                <th className="px-4 py-3 text-right">已實現損益</th>
                <th className="px-4 py-3">備註</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTransactions.map((tx) => {
                const badge = TYPE_BADGE[tx.type];
                const isAuto = isAutoDividendId(tx.id);
                return (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="tabular-nums px-4 py-3 text-slate-700">{tx.date}</td>
                    <td className="px-4 py-3">
                      <span className="font-bold text-slate-900">{tx.symbol}</span>{' '}
                      <span className="text-slate-600">{tx.name}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {isAuto && (
                          <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            自動
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right font-medium text-slate-800">
                      {renderAmountCell(tx)}
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right text-slate-600">
                      {formatCurrency(tx.fee)}
                    </td>
                    <td className="tabular-nums px-4 py-3 text-right text-slate-600">
                      {formatCurrency(tx.tax)}
                    </td>
                    <td
                      className={`tabular-nums px-4 py-3 text-right font-semibold ${getPnLColorClass(
                        tx.netCashFlow,
                      )}`}
                    >
                      {tx.type === 'STOCK_DIVIDEND'
                        ? '-'
                        : formatSignedCurrency(tx.netCashFlow)}
                    </td>
                    <td
                      className={`tabular-nums px-4 py-3 text-right font-semibold ${
                        tx.realizedPnL !== null
                          ? getPnLColorClass(tx.realizedPnL)
                          : 'text-slate-400'
                      }`}
                    >
                      {tx.realizedPnL !== null ? formatSignedCurrency(tx.realizedPnL) : '-'}
                    </td>
                    <td className="max-w-[160px] truncate px-4 py-3 text-xs text-slate-500">
                      {tx.note || '-'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {isAuto ? (
                        <span className="text-xs font-medium text-slate-400">自動計算</span>
                      ) : confirmDeleteId === tx.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (tx.type === 'BUY' || tx.type === 'STOCK_DIVIDEND') {
                                const simulated = allTransactions.filter(
                                  (item) => item.id !== tx.id,
                                );
                                const check = validateSymbolTimeline(
                                  simulated,
                                  tx.symbol,
                                );
                                if (!check.valid) {
                                  setImportFeedback({
                                    kind: 'error',
                                    message:
                                      check.errorMessage ??
                                      '無法刪除：會導致後續賣出紀錄超出持有股數',
                                  });
                                  setConfirmDeleteId(null);
                                  return;
                                }
                              }
                              deleteTransaction(tx.id);
                              setConfirmDeleteId(null);
                            }}
                            className="rounded bg-rose-600 px-2 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                          >
                            確認刪除
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditTransaction(tx)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                            title="編輯"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(tx.id)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-rose-600"
                            title="刪除"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}

              {filteredTransactions.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-sm text-slate-500">
                    找不到符合篩選條件的交易紀錄。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
