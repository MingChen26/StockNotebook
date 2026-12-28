'use client';

import React, { useEffect, useState } from 'react';
import { signIn } from 'next-auth/react';
import { Save, RotateCcw, Cloud, RefreshCw, Sparkles, Trash2, Check, ExternalLink } from 'lucide-react';
import { calculateFee, calculateTax } from '@/lib/calculator';
import { formatCurrency } from '@/lib/format';
import { DEFAULT_SETTINGS } from '@/lib/storage';
import { useNotebook } from './Providers';
import type { Settings } from '@/types/stock';

export function SettingsView() {
  const {
    db,
    updateSettings,
    syncStatus,
    syncError,
    lastSyncedAt,
    googleAuthConfigured,
    isAuthenticated,
    userEmail,
    conflictRemoteDb,
    customDriveFileId,
    activeDriveFileId,
    activeDriveFileName,
    updateCustomDriveFileId,
    syncNow,
    resolveConflictUseRemote,
    resolveConflictUseLocal,
    loadSampleData,
    clearAllData,
  } = useNotebook();

  const [form, setForm] = useState<Settings>(db.settings);
  const [driveFileInput, setDriveFileInput] = useState(customDriveFileId);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    setForm(db.settings);
  }, [db.settings]);

  useEffect(() => {
    setDriveFileInput(customDriveFileId);
  }, [customDriveFileId]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(form);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const sampleFee = calculateFee(100, 1000, form);
  const sampleOddFee = calculateFee(100, 100, form);
  const sampleStockTax = calculateTax(100, 1000, 'STOCK', form);
  const sampleEtfTax = calculateTax(100, 1000, 'ETF', form);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Fee & Tax Settings */}
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">手續費與稅率參數設定</h2>
            <p className="text-xs text-slate-500">
              設定交易預設費率、券商折數與最低手續費（僅影響後續新增或套用試算的交易）
            </p>
          </div>
          <button
            type="button"
            onClick={() => setForm(DEFAULT_SETTINGS)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            還原台股預設值
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              預設手續費率 (如 0.001425)
            </label>
            <input
              type="number"
              step="0.000001"
              min="0"
              value={form.defaultFeeRate}
              onChange={(e) =>
                setForm({ ...form, defaultFeeRate: parseFloat(e.target.value) || 0 })
              }
              className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              券商折扣 (預設 1 代表無折扣，如 0.6 為 6 折)
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              max="1"
              value={form.feeDiscount}
              onChange={(e) =>
                setForm({ ...form, feeDiscount: parseFloat(e.target.value) || 0 })
              }
              className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              整股最低手續費 (元)
            </label>
            <input
              type="number"
              step="1"
              min="0"
              value={form.minFee}
              onChange={(e) =>
                setForm({ ...form, minFee: parseInt(e.target.value, 10) || 0 })
              }
              className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              零股最低手續費 (元)
            </label>
            <input
              type="number"
              step="1"
              min="0"
              value={form.oddLotMinFee}
              onChange={(e) =>
                setForm({ ...form, oddLotMinFee: parseInt(e.target.value, 10) || 0 })
              }
              className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              一般股票證交稅率 (0.003)
            </label>
            <input
              type="number"
              step="0.0001"
              min="0"
              value={form.stockTaxRate}
              onChange={(e) =>
                setForm({ ...form, stockTaxRate: parseFloat(e.target.value) || 0 })
              }
              className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              ETF 證交稅率 (0.001)
            </label>
            <input
              type="number"
              step="0.0001"
              min="0"
              value={form.etfTaxRate}
              onChange={(e) =>
                setForm({ ...form, etfTaxRate: parseFloat(e.target.value) || 0 })
              }
              className="tabular-nums w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>

        {/* Live Preview */}
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
          <div className="font-semibold text-slate-800">即時試算預覽 (以單價 100 元為例)：</div>
          <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div>買進 1,000 股手續費：{formatCurrency(sampleFee)} 元</div>
            <div>買進 100 股零股手續費：{formatCurrency(sampleOddFee)} 元</div>
            <div>賣出 1,000 股一般證交稅：{formatCurrency(sampleStockTax)} 元</div>
            <div>賣出 1,000 股 ETF 證交稅：{formatCurrency(sampleEtfTax)} 元</div>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-3">
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
              <Check className="h-4 w-4" />
              設定已儲存
            </span>
          )}
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            <Save className="h-4 w-4" />
            儲存參數設定
          </button>
        </div>
      </form>

      {/* Google Drive Cloud Sync */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Google Drive 雲端同步（支援指定檔案）
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                可指定您 Google 雲端硬碟中的任意 JSON 檔案（貼上分享連結或 File ID），未指定時預設讀寫根目錄的 `stock_notebook_db.json`。
              </p>
            </div>
          </div>
        </div>

        {/* Specify Google Drive File */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4">
          <label className="mb-1.5 block text-xs font-semibold text-slate-700">
            指定 Google Drive 檔案網址或 File ID（選填）
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={driveFileInput}
              onChange={(e) => setDriveFileInput(e.target.value)}
              placeholder="例如：https://drive.google.com/file/d/1AbC.../view 或直接輸入 File ID"
              className="min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            <button
              type="button"
              onClick={() => void updateCustomDriveFileId(driveFileInput)}
              disabled={syncStatus === 'syncing'}
              className="rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              套用並同步
            </button>
          </div>
          {activeDriveFileId && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span>
                目前同步檔案：
                <span className="font-semibold text-slate-900">
                  {activeDriveFileName || '指定檔案'}
                </span>{' '}
                (<code className="rounded bg-slate-100 px-1 py-0.5">{activeDriveFileId}</code>)
              </span>
              <a
                href={`https://drive.google.com/file/d/${encodeURIComponent(activeDriveFileId)}/view`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
              >
                開啟檔案
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>

        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
          {!googleAuthConfigured ? (
            <div className="space-y-1.5 text-xs text-slate-600">
              <div className="font-semibold text-slate-800">
                目前為本機離線模式 (localStorage)
              </div>
              <p>
                若需啟用 Google 登入與雲端硬碟同步，請於 `.env.local` 或 Vercel 環境變數中設定{' '}
                <code className="rounded bg-slate-200 px-1 py-0.5">GOOGLE_CLIENT_ID</code> 與{' '}
                <code className="rounded bg-slate-200 px-1 py-0.5">GOOGLE_CLIENT_SECRET</code>。
              </p>
            </div>
          ) : !isAuthenticated ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600">
                尚未登入 Google 帳號，目前資料僅儲存於此瀏覽器的本機儲存空間。
              </div>
              <button
                type="button"
                onClick={() => void signIn('google')}
                className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                登入 Google 帳號
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-700">
                  已連結帳號：<span className="font-semibold">{userEmail}</span>
                  {lastSyncedAt && (
                    <span className="ml-2 text-slate-500">
                      (最後同步：{new Date(lastSyncedAt).toLocaleString('zh-TW')})
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void syncNow(false)}
                  disabled={syncStatus === 'syncing'}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                  />
                  立即同步
                </button>
              </div>

              {syncError && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  {syncError}
                </div>
              )}

              {syncStatus === 'conflict' && conflictRemoteDb && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3">
                  <div className="text-xs text-amber-900">
                    雲端紀錄數：{conflictRemoteDb.transactions.length} 筆（更新時間：
                    {new Date(conflictRemoteDb.updatedAt).toLocaleString('zh-TW')}）；本機紀錄數：
                    {db.transactions.length} 筆
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={resolveConflictUseRemote}
                      className="rounded-lg border border-amber-400 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      採用雲端版本
                    </button>
                    <button
                      type="button"
                      onClick={() => void resolveConflictUseLocal()}
                      className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      以本機覆寫雲端
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Data Management */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">資料管理</h2>
        <p className="mt-0.5 text-xs text-slate-500">
          可載入範例投資紀錄進行體驗，或清空目前所有交易資料
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={loadSampleData}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Sparkles className="h-4 w-4 text-amber-500" />
            載入台股範例資料
          </button>

          {confirmClear ? (
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  clearAllData();
                  setConfirmClear(false);
                }}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
              >
                確認清空所有資料
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-4 w-4" />
              清空所有交易資料
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
