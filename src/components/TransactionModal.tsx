'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Calculator, RefreshCw } from 'lucide-react';
import {
  calculateFee,
  calculateTax,
  validateSellTransaction,
  validateSymbolTimeline,
} from '@/lib/calculator';
import { formatCurrency } from '@/lib/format';
import type { StockInfoResult } from '@/lib/twStockApi';
import { useNotebook } from './Providers';
import type { AssetType, Transaction, TransactionType } from '@/types/stock';

interface TransactionModalProps {
  isOpen: boolean;
  editingTransaction: Transaction | null;
  onClose: () => void;
}

const TRADE_TYPE_OPTIONS: Array<{ value: TransactionType; label: string }> = [
  { value: 'BUY', label: '買進' },
  { value: 'SELL', label: '賣出' },
];

function getTodayDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function TransactionModal({
  isOpen,
  editingTransaction,
  onClose,
}: TransactionModalProps) {
  const { db, allTransactions, portfolio, addTransaction, updateTransaction } =
    useNotebook();

  const [type, setType] = useState<TransactionType>('BUY');
  const [date, setDate] = useState(getTodayDate());
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [assetType, setAssetType] = useState<AssetType>('STOCK');
  const [price, setPrice] = useState('');
  const [shares, setShares] = useState('');
  const [fee, setFee] = useState('');
  const [tax, setTax] = useState('');
  const [cashDividend, setCashDividend] = useState('');
  const [note, setNote] = useState('');
  const [feeManual, setFeeManual] = useState(false);
  const [taxManual, setTaxManual] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupStatus, setLookupStatus] = useState<string | null>(null);
  const [nameManuallyEdited, setNameManuallyEdited] = useState(false);
  const lastLookedUpSymbol = useRef('');

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setLookupStatus(null);
    lastLookedUpSymbol.current = '';
    if (editingTransaction) {
      setType(editingTransaction.type);
      setDate(editingTransaction.date);
      setSymbol(editingTransaction.symbol);
      setName(editingTransaction.name);
      setAssetType(editingTransaction.assetType);
      setPrice(editingTransaction.price ? String(editingTransaction.price) : '');
      setShares(editingTransaction.shares ? String(editingTransaction.shares) : '');
      setFee(String(editingTransaction.fee));
      setTax(String(editingTransaction.tax));
      setCashDividend(
        editingTransaction.cashDividend ? String(editingTransaction.cashDividend) : '',
      );
      setNote(editingTransaction.note);
      setFeeManual(true);
      setTaxManual(true);
      setNameManuallyEdited(true);
    } else {
      setType('BUY');
      setDate(getTodayDate());
      setSymbol('');
      setName('');
      setAssetType('STOCK');
      setPrice('');
      setShares('');
      setFee('0');
      setTax('0');
      setCashDividend('');
      setNote('');
      setFeeManual(false);
      setTaxManual(false);
      setNameManuallyEdited(false);
    }
  }, [editingTransaction, isOpen]);

  const knownSymbols = useMemo(() => {
    const map = new Map<string, { name: string; assetType: AssetType }>();
    for (const h of portfolio.holdings) {
      map.set(h.symbol, { name: h.name, assetType: h.assetType });
    }
    return map;
  }, [portfolio.holdings]);

  const handleSymbolChange = (val: string) => {
    const upper = val.toUpperCase();
    setSymbol(upper);
    setNameManuallyEdited(false);
    setLookupStatus(null);
    const clean = upper.trim();
    const known = knownSymbols.get(clean);
    if (known) {
      setName(known.name);
      setAssetType(known.assetType);
      setLookupStatus(`已從現有持股帶入：${known.name}`);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const clean = symbol.trim().toUpperCase();
    if (clean.length < 4) {
      setLookupLoading(false);
      return;
    }
    if (nameManuallyEdited && editingTransaction?.symbol === clean) {
      return;
    }
    if (knownSymbols.has(clean) || lastLookedUpSymbol.current === clean) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLookupLoading(true);
      setLookupStatus(null);
      try {
        const res = await fetch(`/api/stock/info?symbol=${encodeURIComponent(clean)}`, {
          signal: controller.signal,
        });
        lastLookedUpSymbol.current = clean;
        if (!res.ok) {
          setLookupStatus('查無此代號，請手動輸入名稱');
          return;
        }
        const info = (await res.json()) as StockInfoResult;
        if (!nameManuallyEdited) {
          setName(info.name);
          setAssetType(info.assetType);
        }
        setLookupStatus(`已自動帶入：${info.name}`);
      } catch (err) {
        if ((err as { name?: string }).name !== 'AbortError') {
          setLookupStatus('無法連線查詢股票名稱，請手動輸入');
        }
      } finally {
        setLookupLoading(false);
      }
    }, 400);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [editingTransaction?.symbol, isOpen, knownSymbols, nameManuallyEdited, symbol]);

  useEffect(() => {
    if (!isOpen) return;
    const p = parseFloat(price) || 0;
    const s = parseFloat(shares) || 0;

    if (type === 'BUY' || type === 'SELL') {
      if (!feeManual) {
        setFee(String(calculateFee(p, s, db.settings)));
      }
      if (!taxManual) {
        setTax(
          type === 'SELL' ? String(calculateTax(p, s, assetType, db.settings)) : '0',
        );
      }
    }
  }, [assetType, db.settings, feeManual, isOpen, price, shares, taxManual, type]);

  const applyDefaultCalculation = () => {
    const p = parseFloat(price) || 0;
    const s = parseFloat(shares) || 0;
    setFeeManual(false);
    setTaxManual(false);
    if (type === 'BUY' || type === 'SELL') {
      setFee(String(calculateFee(p, s, db.settings)));
      setTax(type === 'SELL' ? String(calculateTax(p, s, assetType, db.settings)) : '0');
    }
  };

  const sellCheck = useMemo(() => {
    if (type !== 'SELL' || !symbol.trim() || !date) {
      return { valid: true, availableOnDate: 0 };
    }
    return validateSellTransaction(allTransactions, {
      id: editingTransaction?.id,
      symbol,
      date,
      shares: parseFloat(shares) || 0,
    });
  }, [allTransactions, date, editingTransaction?.id, shares, symbol, type]);

  const previewSummary = useMemo(() => {
    const p = parseFloat(price) || 0;
    const s = parseFloat(shares) || 0;
    const f = parseFloat(fee) || 0;
    const t = parseFloat(tax) || 0;
    const div = parseFloat(cashDividend) || 0;

    if (type === 'BUY') {
      return { label: '買進總支出', value: p * s + f };
    }
    if (type === 'SELL') {
      return { label: '賣出淨收入', value: p * s - f - t };
    }
    if (type === 'CASH_DIVIDEND') {
      return { label: '現金股利淨額', value: div - f - t };
    }
    return { label: '配發股數', value: s };
  }, [cashDividend, fee, price, shares, tax, type]);

  if (!isOpen) return null;

  const isLegacyDividendEdit =
    Boolean(editingTransaction) &&
    (type === 'CASH_DIVIDEND' || type === 'STOCK_DIVIDEND');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSymbol = symbol.trim().toUpperCase();
    if (!date) {
      setError('請選擇交易日期');
      return;
    }
    if (!cleanSymbol) {
      setError('請輸入股票代號');
      return;
    }

    const p = parseFloat(price) || 0;
    const s = parseFloat(shares) || 0;
    const f = parseFloat(fee) || 0;
    const t = parseFloat(tax) || 0;
    const div = parseFloat(cashDividend) || 0;

    if ((type === 'BUY' || type === 'SELL') && (p <= 0 || s <= 0)) {
      setError('買進與賣出交易的單價與股數必須大於 0');
      return;
    }
    if (type === 'SELL') {
      const check = validateSellTransaction(allTransactions, {
        id: editingTransaction?.id,
        symbol: cleanSymbol,
        date,
        shares: s,
      });
      if (!check.valid) {
        setError(check.errorMessage ?? '賣出股數不得大於持有股數');
        return;
      }
    }
    if (type === 'CASH_DIVIDEND' && div <= 0) {
      setError('請輸入有效的現金股利總額');
      return;
    }
    if (type === 'STOCK_DIVIDEND' && s <= 0) {
      setError('請輸入有效的股票股利股數');
      return;
    }

    const payload = {
      date,
      symbol: cleanSymbol,
      name: name.trim(),
      assetType,
      type,
      price: type === 'BUY' || type === 'SELL' ? p : 0,
      shares: type === 'CASH_DIVIDEND' ? 0 : s,
      fee: type === 'STOCK_DIVIDEND' ? 0 : f,
      tax: type === 'SELL' || type === 'CASH_DIVIDEND' ? t : 0,
      cashDividend: type === 'CASH_DIVIDEND' ? div : 0,
      note: note.trim(),
    };

    if (editingTransaction) {
      const updatedTx = { ...payload, id: editingTransaction.id };
      if (type === 'BUY' || type === 'STOCK_DIVIDEND') {
        const simulated = allTransactions.map((item) =>
          item.id === editingTransaction.id ? updatedTx : item,
        );
        const timelineCheck = validateSymbolTimeline(simulated, cleanSymbol);
        if (!timelineCheck.valid) {
          setError(
            timelineCheck.errorMessage ?? '此修改會導致後續賣出紀錄超出持有股數',
          );
          return;
        }
      }
      updateTransaction(updatedTx);
    } else {
      addTransaction(payload);
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">
              {editingTransaction ? '編輯交易紀錄' : '新增交易紀錄'}
            </h3>
            {!isLegacyDividendEdit && (
              <p className="text-xs text-slate-500">
                僅需記錄買進與賣出，現金股利與股票股利將依網路除權息資料自動計算
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {!isLegacyDividendEdit && (
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1">
              {TRADE_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setType(opt.value);
                    setFeeManual(false);
                    setTaxManual(false);
                  }}
                  className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
                    type === opt.value
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                交易日期
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                商品類型
              </label>
              <select
                value={assetType}
                onChange={(e) => setAssetType(e.target.value as AssetType)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              >
                <option value="STOCK">一般股票 (證交稅 0.3%)</option>
                <option value="ETF">ETF (證交稅 0.1%)</option>
                <option value="BOND_ETF">債券 ETF (證交稅 0%)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                股票代號
              </label>
              <input
                type="text"
                list="known-symbols"
                value={symbol}
                onChange={(e) => handleSymbolChange(e.target.value)}
                placeholder="例如：2330"
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold uppercase text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <datalist id="known-symbols">
                {Array.from(knownSymbols.entries()).map(([sym, info]) => (
                  <option key={sym} value={sym}>
                    {info.name}
                  </option>
                ))}
              </datalist>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">股票名稱</label>
                {lookupLoading && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-blue-600">
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    查詢中...
                  </span>
                )}
              </div>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setNameManuallyEdited(true);
                  setName(e.target.value);
                }}
                placeholder="輸入代號自動帶入，例如：台積電"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              {lookupStatus && (
                <p className="mt-1 text-[11px] text-slate-500">{lookupStatus}</p>
              )}
            </div>
          </div>

          {(type === 'BUY' || type === 'SELL') && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    成交單價
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="0.00"
                    required
                    className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">
                      成交股數
                    </label>
                    {type === 'SELL' && symbol.trim() && (
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="tabular-nums">
                          可賣：{formatCurrency(sellCheck.availableOnDate)} 股
                        </span>
                        {sellCheck.availableOnDate > 0 && (
                          <button
                            type="button"
                            onClick={() => setShares(String(sellCheck.availableOnDate))}
                            className="font-semibold text-blue-600 hover:underline"
                          >
                            全部
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    value={shares}
                    onChange={(e) => setShares(e.target.value)}
                    placeholder="1000"
                    required
                    className={`tabular-nums w-full rounded-lg border px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-1 ${
                      type === 'SELL' && !sellCheck.valid
                        ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500 focus:ring-rose-500'
                        : 'border-slate-300 focus:border-blue-500 focus:ring-blue-500'
                    }`}
                  />
                  {type === 'SELL' && !sellCheck.valid && sellCheck.errorMessage && (
                    <p className="mt-1 text-[11px] font-medium text-rose-600">
                      {sellCheck.errorMessage}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700">
                      手續費 (可手動覆寫)
                    </label>
                    <button
                      type="button"
                      onClick={applyDefaultCalculation}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-800"
                    >
                      <Calculator className="h-3 w-3" />
                      套用預設試算
                    </button>
                  </div>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={fee}
                    onChange={(e) => {
                      setFeeManual(true);
                      setFee(e.target.value);
                    }}
                    className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>

                {type === 'SELL' && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      證券交易稅 (可手動覆寫)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={tax}
                      onChange={(e) => {
                        setTaxManual(true);
                        setTax(e.target.value);
                      }}
                      className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                )}
              </div>
            </>
          )}

          {type === 'CASH_DIVIDEND' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  現金股利總額 (稅費前)
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  value={cashDividend}
                  onChange={(e) => setCashDividend(e.target.value)}
                  required
                  className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  匯費
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={fee}
                  onChange={(e) => setFee(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  二代健保補充保費
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={tax}
                  onChange={(e) => setTax(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>
          )}

          {type === 'STOCK_DIVIDEND' && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                獲得配股股數
              </label>
              <input
                type="number"
                step="1"
                min="1"
                value={shares}
                onChange={(e) => setShares(e.target.value)}
                required
                className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">備註</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="選填，例如：長期投資、波段操作"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center justify-between rounded-xl bg-slate-900 px-4 py-3 text-white">
            <span className="text-xs font-medium text-slate-300">{previewSummary.label}</span>
            <span className="tabular-nums text-base font-bold">
              {type === 'STOCK_DIVIDEND'
                ? `${formatCurrency(previewSummary.value)} 股`
                : `NT$ ${formatCurrency(previewSummary.value)}`}
            </span>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
            >
              {editingTransaction ? '儲存變更' : '確認新增'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
