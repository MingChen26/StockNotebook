'use client';

import React, { useEffect, useRef, useState } from 'react';
import { signIn } from 'next-auth/react';
import {
  Save,
  RotateCcw,
  Cloud,
  RefreshCw,
  Sparkles,
  Trash2,
  Check,
  ExternalLink,
  FolderOpen,
  FilePlus2,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  Upload,
  FileSpreadsheet,
  FileJson,
  Database,
  LogOut,
  Fingerprint,
  Archive,
  X,
} from 'lucide-react';
import {
  enrollBiometricLock,
  isBiometricLockSupported,
  isPwaStandalone,
  loadAppLockConfig,
  saveAppLockConfig,
  suppressAppLockTemporarily,
  updateAppLockDelay,
  verifyBiometricLock,
  type AppLockConfig,
} from '@/lib/appLock';
import { APP_LOCK_CHANGED_EVENT } from './AppLockGate';
import { calculateFee, calculateTax } from '@/lib/calculator';
import {
  exportTransactionsToCsv,
  parseDatabaseJson,
  parseTransactionsFromCsv,
} from '@/lib/csv';
import { formatCurrency } from '@/lib/format';
import { DEFAULT_SETTINGS } from '@/lib/storage';
import { useNotebook } from './Providers';
import type { Settings } from '@/types/stock';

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

interface CollapsibleSectionProps {
  title: string;
  description: string;
  icon: React.ReactNode;
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

function CollapsibleSection({
  title,
  description,
  icon,
  summary,
  defaultOpen = false,
  children,
}: CollapsibleSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-slate-50 sm:px-6"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
            {icon}
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            <p className="truncate text-xs text-slate-500">{description}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {summary && (
            <span className="hidden rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-xs font-medium text-slate-600 sm:inline-flex">
              {summary}
            </span>
          )}
          {open ? (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-500" />
          )}
        </div>
      </button>

      {open && (
        <div className="border-t border-slate-200 px-5 py-5 sm:px-6">
          {children}
        </div>
      )}
    </div>
  );
}

export function SettingsView() {
  const {
    db,
    updateSettings,
    syncStatus,
    syncError,
    lastSyncedAt,
    googleAuthConfigured,
    googlePickerConfigured,
    isAuthenticated,
    userEmail,
    conflictRemoteDb,
    activeDriveFileId,
    activeDriveFileName,
    pickDriveFile,
    createNewDriveFile,
    selectDriveFileById,
    backupConfig,
    backupStatus,
    backupError,
    backupFiles,
    pickBackupFolder,
    clearBackupFolder,
    runBackupNow,
    syncNow,
    resolveConflictUseRemote,
    resolveConflictUseLocal,
    signOutAndClear,
    loadSampleData,
    clearAllData,
    importData,
  } = useNotebook();

  const [form, setForm] = useState<Settings>(db.settings);
  const [manualFileInput, setManualFileInput] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [lockSupported, setLockSupported] = useState(false);
  const [isPwa, setIsPwa] = useState(false);
  const [lockConfig, setLockConfig] = useState<AppLockConfig | null>(null);
  const [lockBusy, setLockBusy] = useState(false);
  const [lockMessage, setLockMessage] = useState<string | null>(null);

  useEffect(() => {
    setForm(db.settings);
  }, [db.settings]);

  useEffect(() => {
    setIsPwa(isPwaStandalone());
    setLockConfig(loadAppLockConfig());
    void isBiometricLockSupported().then(setLockSupported);
  }, []);

  const handleEnableOrRebindLock = async () => {
    setLockBusy(true);
    setLockMessage(null);
    try {
      const cfg = await enrollBiometricLock(userEmail || 'Stock Notebook');
      setLockConfig(cfg);
      window.dispatchEvent(new Event(APP_LOCK_CHANGED_EVENT));
      setLockMessage('已綁定本機生物辨識／手機密碼鎖');
    } catch (err) {
      setLockMessage(
        err instanceof Error ? err.message : '啟用安全鎖失敗，請確認裝置已設定螢幕鎖定',
      );
    } finally {
      setLockBusy(false);
    }
  };

  const handleDisableLock = async () => {
    if (!lockConfig) return;
    setLockBusy(true);
    setLockMessage(null);
    try {
      const ok = await verifyBiometricLock(lockConfig);
      if (!ok) {
        setLockMessage('需通過生物辨識或手機密碼驗證才能停用安全鎖');
        return;
      }
      saveAppLockConfig(null);
      setLockConfig(null);
      window.dispatchEvent(new Event(APP_LOCK_CHANGED_EVENT));
      setLockMessage('已停用 App 安全鎖');
    } catch {
      setLockMessage('已取消驗證，安全鎖維持啟用');
    } finally {
      setLockBusy(false);
    }
  };

  const handleChangeLockDelay = (delayMs: number) => {
    updateAppLockDelay(delayMs);
    const updated = loadAppLockConfig();
    setLockConfig(updated);
    window.dispatchEvent(new Event(APP_LOCK_CHANGED_EVENT));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(form);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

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

  const sampleFee = calculateFee(100, 1000, form);
  const sampleOddFee = calculateFee(100, 100, form);
  const sampleStockTax = calculateTax(100, 1000, 'STOCK', form);
  const sampleEtfTax = calculateTax(100, 1000, 'ETF', form);

  const feeSummary =
    form.feeDiscount === 1
      ? '手續費無折扣'
      : `手續費 ${Number((form.feeDiscount * 10).toFixed(2))} 折`;

  const driveSummary = !googleAuthConfigured || !isAuthenticated
    ? '本機模式'
    : syncStatus === 'syncing'
      ? '同步中'
      : syncStatus === 'synced'
        ? '已同步'
        : syncStatus === 'conflict' || syncStatus === 'error'
          ? '同步異常'
          : '未選檔';

  const backupSummary = !googleAuthConfigured || !isAuthenticated
    ? '需登入 Google'
    : !backupConfig?.folderId
      ? '未啟用'
      : backupStatus === 'backing_up'
        ? '備份中'
        : backupStatus === 'error'
          ? '備份異常'
          : backupConfig.lastBackupMonth
            ? `已備份 ${backupConfig.lastBackupMonth}`
            : '待備份';

  const lockSummary = !lockSupported
    ? '裝置不支援'
    : lockConfig?.enabled
      ? '已啟用'
      : '未啟用';

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {/* Fee & Tax Settings */}
      <CollapsibleSection
        title="手續費與稅率設定"
        description="設定交易預設費率、券商折數與最低手續費"
        icon={<SlidersHorizontal className="h-5 w-5 text-slate-700" />}
        summary={feeSummary}
      >
        <form onSubmit={handleSave}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
            <p className="text-xs text-slate-500">
              僅影響後續新增或套用試算的交易紀錄
            </p>
            <button
              type="button"
              onClick={() => setForm(DEFAULT_SETTINGS)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              還原台股預設值
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
            儲存設定
          </button>
        </div>
        </form>
      </CollapsibleSection>

      {/* Google Drive Cloud Sync */}
      <CollapsibleSection
        title="Google Drive 雲端同步（最小權限 drive.file）"
        description="僅存取您透過選檔視窗授權或由本 App 建立的單一檔案"
        icon={<Cloud className="h-5 w-5 text-blue-600" />}
        summary={driveSummary}
      >
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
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
                  {activeDriveFileId && (
                    <span className="ml-2 inline-flex items-center gap-1 text-slate-600">
                      · 授權檔案：
                      <span className="font-semibold text-slate-900">
                        {activeDriveFileName || activeDriveFileId}
                      </span>
                      <a
                        href={`https://drive.google.com/file/d/${encodeURIComponent(activeDriveFileId)}/view`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-blue-600 hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </span>
                  )}
                  {lastSyncedAt && (
                    <span className="ml-2 text-slate-500">
                      (最後同步：{new Date(lastSyncedAt).toLocaleString('zh-TW')})
                    </span>
                  )}
                </div>
                {activeDriveFileId && (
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
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    suppressAppLockTemporarily(30000);
                    void pickDriveFile();
                  }}
                  disabled={!googlePickerConfigured || syncStatus === 'syncing'}
                  title={
                    googlePickerConfigured
                      ? '開啟 Google Drive 選檔視窗授權單一檔案'
                      : '需先於環境變數設定 GOOGLE_API_KEY 才能開啟 Google 選檔視窗'
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  從 Google Drive 選擇檔案
                </button>
                <button
                  type="button"
                  onClick={() => void createNewDriveFile()}
                  disabled={syncStatus === 'syncing'}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  建立新的同步檔案
                </button>
                <button
                  type="button"
                  onClick={() => void signOutAndClear()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  登出 Google 帳號
                </button>
              </div>

              {!googlePickerConfigured && (
                <p className="text-[11px] text-slate-500">
                  提示：若要使用「從 Google Drive 選擇檔案」視窗，請於環境變數設定{' '}
                  <code className="rounded bg-slate-200 px-1 py-0.5">GOOGLE_API_KEY</code>
                  （並於 Google Cloud Console 啟用 Google Picker API）。
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                <input
                  type="text"
                  value={manualFileInput}
                  onChange={(e) => setManualFileInput(e.target.value)}
                  placeholder="若已授權過該檔案，也可貼上連結或 File ID 切換"
                  className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (manualFileInput.trim()) {
                      void selectDriveFileById(manualFileInput);
                    }
                  }}
                  disabled={!manualFileInput.trim() || syncStatus === 'syncing'}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  切換檔案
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
      </CollapsibleSection>

      {/* Google Drive Monthly Auto-Backup */}
      <CollapsibleSection
        title="Google Drive 每月自動備份"
        description="自訂備份資料夾，每月自動備份並最多保留 6 份"
        icon={<Archive className="h-5 w-5 text-emerald-600" />}
        summary={backupSummary}
      >
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
          {!googleAuthConfigured ? (
            <p className="text-xs text-slate-600">
              目前為本機離線模式，請先設定 Google OAuth 後即可使用 Google Drive 每月自動備份。
            </p>
          ) : !isAuthenticated ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600">
                請先登入 Google 帳號，再選擇要存放每月自動備份的資料夾。
              </p>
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
              {backupConfig?.folderId ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
                  <div>
                    備份資料夾：
                    <span className="font-semibold text-slate-900">
                      {backupConfig.folderName}
                    </span>
                    <a
                      href={`https://drive.google.com/drive/folders/${encodeURIComponent(backupConfig.folderId)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-1 inline-flex items-center gap-0.5 text-blue-600 hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    {backupConfig.lastBackupAt && (
                      <span className="ml-2 text-slate-500">
                        (上次備份：{new Date(backupConfig.lastBackupAt).toLocaleString('zh-TW')})
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-600">
                  尚未選擇備份資料夾，目前不會執行自動備份。
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    suppressAppLockTemporarily(30000);
                    void pickBackupFolder();
                  }}
                  disabled={!googlePickerConfigured || backupStatus === 'backing_up'}
                  title={
                    googlePickerConfigured
                      ? '開啟 Google Drive 資料夾選取視窗'
                      : '需先於環境變數設定 GOOGLE_API_KEY 才能開啟 Google 選檔視窗'
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  {backupConfig?.folderId ? '更換備份資料夾' : '選擇備份資料夾'}
                </button>

                {backupConfig?.folderId && (
                  <>
                    <button
                      type="button"
                      onClick={() => void runBackupNow()}
                      disabled={backupStatus === 'backing_up' || db.transactions.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${backupStatus === 'backing_up' ? 'animate-spin' : ''}`}
                      />
                      立即備份
                    </button>
                    <button
                      type="button"
                      onClick={clearBackupFolder}
                      disabled={backupStatus === 'backing_up'}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      清除路徑（停用備份）
                    </button>
                  </>
                )}
              </div>

              {!googlePickerConfigured && (
                <p className="text-[11px] text-slate-500">
                  提示：需於環境變數設定{' '}
                  <code className="rounded bg-slate-200 px-1 py-0.5">GOOGLE_API_KEY</code>{' '}
                  才能開啟 Google Drive 資料夾選取視窗。
                </p>
              )}

              {backupError && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  {backupError}
                </div>
              )}

              {backupConfig?.folderId && backupFiles.length > 0 && (
                <div className="space-y-1.5 border-t border-slate-200 pt-3">
                  <div className="text-xs font-semibold text-slate-700">
                    雲端備份紀錄（最多保留 6 份）：
                  </div>
                  <ul className="space-y-1">
                    {backupFiles.map((file) => (
                      <li
                        key={file.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                      >
                        <div className="min-w-0 truncate text-slate-800">
                          <span className="font-medium">{file.name}</span>
                          {(file.modifiedTime || file.createdTime) && (
                            <span className="ml-2 text-slate-500">
                              {new Date(
                                file.modifiedTime || file.createdTime || '',
                              ).toLocaleString('zh-TW')}
                            </span>
                          )}
                        </div>
                        <a
                          href={`https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 text-blue-600 hover:underline"
                        >
                          開啟
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </CollapsibleSection>

      {/* Import / Export */}
      <CollapsibleSection
        title="匯入與匯出備份 (CSV / JSON)"
        description="從 CSV 或 JSON 匯入合併交易紀錄，或匯出完整備份"
        icon={<Upload className="h-5 w-5 text-slate-700" />}
        summary={`共 ${db.transactions.length} 筆紀錄`}
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.json"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => {
                suppressAppLockTemporarily(30000);
                fileInputRef.current?.click();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-4 w-4" />
              匯入 CSV / JSON
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={db.transactions.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              匯出 CSV
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              disabled={db.transactions.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <FileJson className="h-4 w-4" />
              匯出 JSON
            </button>
          </div>

          {importFeedback && (
            <div
              className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
                importFeedback.kind === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              <span>{importFeedback.message}</span>
              <button
                type="button"
                onClick={() => setImportFeedback(null)}
                className="font-semibold underline"
              >
                關閉
              </button>
            </div>
          )}
        </div>
      </CollapsibleSection>

      {/* App Biometric / Passcode Lock */}
      <CollapsibleSection
        title="App 安全鎖（生物辨識／手機密碼）"
        description="開啟 PWA 或從背景切回時，需透過 Face ID／指紋或手機解鎖密碼驗證"
        icon={<Fingerprint className="h-5 w-5 text-slate-700" />}
        summary={lockSummary}
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
            <div className="font-semibold text-slate-800">
              目前狀態：{lockSummary}
              {isPwa ? '（已偵測為手機 App / PWA 模式）' : '（目前為一般網頁瀏覽器模式）'}
            </div>
            <p className="mt-1">
              使用瀏覽器原生 WebAuthn 平台驗證器（支援 iOS Face ID／Touch ID／密碼、Android 指紋／PIN、Windows Hello）。
            </p>
          </div>

          {!lockSupported ? (
            <p className="text-xs text-slate-500">
              此裝置或瀏覽器目前不支援平台生物辨識安全鎖。
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={lockBusy}
                  onClick={() => void handleEnableOrRebindLock()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Fingerprint className="h-4 w-4" />
                  {lockConfig?.enabled ? '重新綁定此裝置' : '啟用生物辨識／手機密碼鎖'}
                </button>

                {lockConfig?.enabled && !isPwa && (
                  <button
                    type="button"
                    disabled={lockBusy}
                    onClick={() => void handleDisableLock()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    停用安全鎖
                  </button>
                )}
              </div>

              {lockConfig?.enabled && isPwa && (
                <p className="text-[11px] text-slate-500">
                  手機 App (PWA) 模式下安全鎖為強制保護，可隨時重新綁定或調整重新鎖定時機。
                </p>
              )}

              {lockConfig?.enabled && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <label className="text-xs font-semibold text-slate-700">
                    切回前景重新鎖定時機：
                  </label>
                  <select
                    value={lockConfig.reLockDelayMs}
                    onChange={(e) => handleChangeLockDelay(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                  >
                    <option value={0}>立即鎖定</option>
                    <option value={60000}>離開超過 1 分鐘</option>
                    <option value={300000}>離開超過 5 分鐘</option>
                  </select>
                </div>
              )}

              {lockMessage && (
                <p className="text-xs font-medium text-blue-700">{lockMessage}</p>
              )}
            </div>
          )}
        </div>
      </CollapsibleSection>

      {/* Data Management */}
      <CollapsibleSection
        title="資料管理"
        description="載入範例投資紀錄進行體驗，或清空目前所有交易資料"
        icon={<Database className="h-5 w-5 text-slate-700" />}
        summary="範例 / 清空"
      >
        <div className="flex flex-wrap items-center gap-3">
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
      </CollapsibleSection>
    </div>
  );
}
