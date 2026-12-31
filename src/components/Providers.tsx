'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { SessionProvider, signOut, useSession } from 'next-auth/react';
import {
  calculatePortfolio,
  generateAutoDividendTransactions,
  validateSymbolTimeline,
} from '@/lib/calculator';
import {
  clearLocalUserData,
  createEmptyDB,
  createSampleDB,
  DEFAULT_SETTINGS,
  loadDividendCache,
  loadDriveBackupConfig,
  loadLivePricesCache,
  loadLocalDB,
  loadSelectedDriveFileId,
  saveDividendCache,
  saveDriveBackupConfig,
  saveLivePricesCache,
  saveLocalDB,
  saveSelectedDriveFileId,
} from '@/lib/storage';
import {
  getCurrentBackupMonth,
  shouldRunMonthlyBackup,
  type AutoBackupConfig,
  type DriveBackupFile,
} from '@/lib/backup';
import { openGoogleDriveFolderPicker, openGoogleDrivePicker } from '@/lib/googlePicker';
import type { DividendEvent, StockInfoResult } from '@/lib/twStockApi';
import type {
  PortfolioResult,
  Settings,
  StockNotebookDB,
  Transaction,
} from '@/types/stock';

export type SyncStatus = 'local' | 'syncing' | 'synced' | 'error' | 'conflict';
export type BackupStatus = 'disabled' | 'idle' | 'backing_up' | 'backed_up' | 'error';

interface NotebookContextValue {
  db: StockNotebookDB;
  allTransactions: Transaction[];
  portfolio: PortfolioResult;
  syncStatus: SyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  googleAuthConfigured: boolean;
  googlePickerConfigured: boolean;
  defaultDriveFileConfigured: boolean;
  authReady: boolean;
  authError: string | null;
  isAuthenticated: boolean;
  userEmail: string | null;
  conflictRemoteDb: StockNotebookDB | null;
  activeDriveFileId: string | null;
  activeDriveFileName: string | null;
  pickDriveFile: () => Promise<void>;
  createNewDriveFile: () => Promise<void>;
  selectDriveFileById: (input: string) => Promise<void>;
  backupConfig: AutoBackupConfig | null;
  backupStatus: BackupStatus;
  backupError: string | null;
  backupFiles: DriveBackupFile[];
  pickBackupFolder: () => Promise<void>;
  clearBackupFolder: () => void;
  runBackupNow: () => Promise<void>;
  refreshBackupList: () => Promise<void>;
  dividendsLoading: boolean;
  autoDividendCount: number;
  refreshDividends: () => Promise<void>;
  livePrices: Record<string, number>;
  effectiveMarketPrices: Record<string, number>;
  pricesLoading: boolean;
  refreshPrices: () => Promise<void>;
  addTransaction: (tx: Omit<Transaction, 'id'> & { id?: string }) => void;
  updateTransaction: (tx: Transaction) => void;
  deleteTransaction: (id: string) => void;
  updateSettings: (settings: Settings) => void;
  updateMarketPrice: (symbol: string, price: number) => void;
  importData: (
    incoming: Partial<StockNotebookDB> & { transactions: Transaction[] },
    mode: 'replace' | 'merge',
  ) => void;
  loadSampleData: () => void;
  clearAllData: () => void;
  syncNow: (force?: boolean) => Promise<void>;
  resolveConflictUseRemote: () => void;
  resolveConflictUseLocal: () => Promise<void>;
  signOutAndClear: () => Promise<void>;
}

const NotebookContext = createContext<NotebookContextValue | null>(null);

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tx-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function NotebookProviderInner({ children }: { children: React.ReactNode }) {
  const { data: session, status: sessionStatus } = useSession();
  const [db, setDb] = useState<StockNotebookDB>(() => createEmptyDB());
  const [hydrated, setHydrated] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [googleAuthConfigured, setGoogleAuthConfigured] = useState(false);
  const [googlePickerConfigured, setGooglePickerConfigured] = useState(false);
  const [defaultDriveFileConfigured, setDefaultDriveFileConfigured] = useState(false);
  const [selectedDriveFileId, setSelectedDriveFileId] = useState<string>('');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [driveFileId, setDriveFileId] = useState<string | null>(null);
  const [driveFileName, setDriveFileName] = useState<string | null>(null);
  const [conflictRemoteDb, setConflictRemoteDb] = useState<StockNotebookDB | null>(null);
  const [initialDrivePullSettled, setInitialDrivePullSettled] = useState(false);
  const [backupConfig, setBackupConfig] = useState<AutoBackupConfig | null>(null);
  const [backupStatus, setBackupStatus] = useState<BackupStatus>('disabled');
  const [backupError, setBackupError] = useState<string | null>(null);
  const [backupFiles, setBackupFiles] = useState<DriveBackupFile[]>([]);
  const [currentBackupMonth, setCurrentBackupMonth] = useState<string>(() =>
    getCurrentBackupMonth(),
  );
  const [dividendsBySymbol, setDividendsBySymbol] = useState<Record<string, DividendEvent[]>>({});
  const [dividendsLoading, setDividendsLoading] = useState(false);
  const [livePrices, setLivePrices] = useState<Record<string, number>>({});
  const [pricesLoading, setPricesLoading] = useState(false);
  const fetchedSymbolsRef = useRef<Set<string>>(new Set());
  const inFlightSymbolsRef = useRef<Set<string>>(new Set());
  const fetchedPriceSymbolsRef = useRef<Set<string>>(new Set());
  const inFlightPriceSymbolsRef = useRef<Set<string>>(new Set());
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialDrivePullDone = useRef(false);
  const attemptedBackupKeyRef = useRef<string | null>(null);
  const fetchedBackupFolderRef = useRef<string | null>(null);
  const backupOpSeqRef = useRef(0);

  const isAuthenticated =
    sessionStatus === 'authenticated' &&
    Boolean(session?.user) &&
    !session?.error;

  useEffect(() => {
    const loaded = loadLocalDB();
    setDb(loaded);
    const cachedDividends = loadDividendCache();
    setDividendsBySymbol(cachedDividends);
    setLivePrices(loadLivePricesCache());
    const savedDriveId = loadSelectedDriveFileId();
    setSelectedDriveFileId(savedDriveId);
    if (savedDriveId) {
      setDriveFileId(savedDriveId);
    }
    const savedBackupConfig = loadDriveBackupConfig();
    setBackupConfig(savedBackupConfig);
    setBackupStatus(savedBackupConfig?.folderId ? 'idle' : 'disabled');
    setHydrated(true);

    fetch('/api/config')
      .then((res) => res.json())
      .then(
        (cfg: {
          googleAuthConfigured?: boolean;
          googlePickerConfigured?: boolean;
          defaultDriveFileConfigured?: boolean;
        }) => {
          setGoogleAuthConfigured(Boolean(cfg.googleAuthConfigured));
          setGooglePickerConfigured(Boolean(cfg.googlePickerConfigured));
          setDefaultDriveFileConfigured(Boolean(cfg.defaultDriveFileConfigured));
        },
      )
      .catch(() => {
        setGoogleAuthConfigured(false);
        setGooglePickerConfigured(false);
        setDefaultDriveFileConfigured(false);
      })
      .finally(() => {
        setConfigLoaded(true);
      });
  }, []);

  const hasDriveTarget = Boolean(selectedDriveFileId || defaultDriveFileConfigured);

  const pushToDrive = useCallback(
    async (
      nextDb: StockNotebookDB,
      force = false,
      overrideFileId?: string | null,
    ) => {
      const targetFileId =
        overrideFileId !== undefined
          ? overrideFileId
          : selectedDriveFileId || driveFileId;
      if (!isAuthenticated || (!targetFileId && !defaultDriveFileConfigured)) {
        return;
      }
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const res = await fetch('/api/drive/sync', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            data: nextDb,
            fileId: targetFileId,
            lastSyncedAt,
            force,
          }),
        });

        if (res.status === 409) {
          const conflict = (await res.json()) as {
            remoteData: StockNotebookDB;
            fileId?: string;
            fileName?: string;
          };
          setConflictRemoteDb(conflict.remoteData);
          if (conflict.fileId) setDriveFileId(conflict.fileId);
          if (conflict.fileName) setDriveFileName(conflict.fileName);
          setSyncStatus('conflict');
          setSyncError('雲端資料較新，請選擇要保留的版本');
          return;
        }

        if (!res.ok) {
          const err = (await res.json()) as { error?: string };
          throw new Error(err.error || '同步失敗');
        }

        const saved = (await res.json()) as {
          fileId: string;
          fileName?: string;
          updatedAt: string;
        };
        setDriveFileId(saved.fileId);
        if (saved.fileName) setDriveFileName(saved.fileName);
        setLastSyncedAt(saved.updatedAt);
        setConflictRemoteDb(null);
        setSyncStatus('synced');
      } catch (err) {
        setSyncStatus('error');
        setSyncError(err instanceof Error ? err.message : '雲端同步失敗');
      }
    },
    [defaultDriveFileConfigured, driveFileId, isAuthenticated, lastSyncedAt, selectedDriveFileId],
  );

  const pullFromDrive = useCallback(
    async (overrideFileId?: string) => {
      const targetId =
        overrideFileId !== undefined ? overrideFileId : selectedDriveFileId;
      if (!isAuthenticated || (!targetId && !defaultDriveFileConfigured)) return;
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const query = targetId ? `?fileId=${encodeURIComponent(targetId)}` : '';
        const res = await fetch(`/api/drive/sync${query}`);
        if (!res.ok) {
          const err = (await res.json()) as { error?: string };
          throw new Error(err.error || '無法讀取 Google Drive 資料');
        }
        const payload = (await res.json()) as {
          fileId: string | null;
          fileName?: string | null;
          data: StockNotebookDB;
        };
        setDriveFileId(payload.fileId);
        setDriveFileName(payload.fileName ?? null);

        const localDb = loadLocalDB();
        const remoteCount = payload.data.transactions?.length ?? 0;
        const localCount = localDb.transactions?.length ?? 0;

        if (remoteCount === 0 && localCount > 0) {
          await pushToDrive(localDb, true, payload.fileId ?? (targetId || null));
          return;
        }

        if (
          localCount > 0 &&
          remoteCount > 0 &&
          new Date(localDb.updatedAt).getTime() > new Date(payload.data.updatedAt).getTime()
        ) {
          setConflictRemoteDb(payload.data);
          setSyncStatus('conflict');
          setSyncError('偵測到本機與雲端皆有資料，請選擇同步方向');
          return;
        }

        const merged: StockNotebookDB = {
          version: payload.data.version ?? 1,
          updatedAt: payload.data.updatedAt ?? new Date().toISOString(),
          transactions: payload.data.transactions ?? [],
          settings: { ...DEFAULT_SETTINGS, ...(payload.data.settings ?? {}) },
          marketPrices: payload.data.marketPrices ?? {},
        };
        setDb(merged);
        saveLocalDB(merged);
        setLastSyncedAt(merged.updatedAt);
        setSyncStatus('synced');
      } catch (err) {
        setSyncStatus('error');
        setSyncError(err instanceof Error ? err.message : '雲端讀取失敗');
      } finally {
        setInitialDrivePullSettled(true);
      }
    },
    [defaultDriveFileConfigured, isAuthenticated, pushToDrive, selectedDriveFileId],
  );

  // Pull from Google Drive once on sign-in
  useEffect(() => {
    if (!hydrated || !configLoaded) return;
    if (!isAuthenticated || !hasDriveTarget) {
      initialDrivePullDone.current = false;
      setInitialDrivePullSettled(true);
      setSyncStatus('local');
      return;
    }
    if (initialDrivePullDone.current) return;
    initialDrivePullDone.current = true;
    setInitialDrivePullSettled(false);
    void pullFromDrive();
  }, [configLoaded, hasDriveTarget, hydrated, isAuthenticated, pullFromDrive]);

  const pickDriveFile = useCallback(async () => {
    if (!isAuthenticated) return;
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    setSyncError(null);
    try {
      const picked = await openGoogleDrivePicker();
      if (!picked) return;
      setSelectedDriveFileId(picked.fileId);
      saveSelectedDriveFileId(picked.fileId);
      setDriveFileId(picked.fileId);
      setDriveFileName(picked.fileName);
      setLastSyncedAt(null);
      await pullFromDrive(picked.fileId);
    } catch (err) {
      setSyncStatus('error');
      setSyncError(err instanceof Error ? err.message : '無法開啟 Google 選檔視窗');
    }
  }, [isAuthenticated, pullFromDrive]);

  const createNewDriveFile = useCallback(async () => {
    if (!isAuthenticated) return;
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const res = await fetch('/api/drive/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: db, fileName: 'stock_notebook_db.json' }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error || '建立 Google Drive 檔案失敗');
      }
      const created = (await res.json()) as {
        fileId: string;
        fileName: string;
        updatedAt: string;
      };
      setSelectedDriveFileId(created.fileId);
      saveSelectedDriveFileId(created.fileId);
      setDriveFileId(created.fileId);
      setDriveFileName(created.fileName);
      setLastSyncedAt(created.updatedAt);
      setConflictRemoteDb(null);
      setSyncStatus('synced');
    } catch (err) {
      setSyncStatus('error');
      setSyncError(err instanceof Error ? err.message : '建立 Google Drive 檔案失敗');
    }
  }, [db, isAuthenticated]);

  const selectDriveFileById = useCallback(
    async (input: string) => {
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      const trimmed = input.trim();
      const pathMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      const queryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
      const cleanId = pathMatch ? pathMatch[1] : queryMatch ? queryMatch[1] : trimmed;

      setSelectedDriveFileId(cleanId);
      saveSelectedDriveFileId(cleanId);
      setDriveFileId(cleanId || null);
      setDriveFileName(null);
      setLastSyncedAt(null);

      if (isAuthenticated && cleanId) {
        await pullFromDrive(cleanId);
      }
    },
    [isAuthenticated, pullFromDrive],
  );

  const commitDb = useCallback(
    (updater: (prev: StockNotebookDB) => StockNotebookDB) => {
      setDb((prev) => {
        const updated = updater(prev);
        if (updated === prev) {
          return prev;
        }
        const next: StockNotebookDB = {
          ...updated,
          version: 1,
          updatedAt: new Date().toISOString(),
        };
        saveLocalDB(next);

        if (isAuthenticated && hasDriveTarget) {
          if (syncTimerRef.current) {
            clearTimeout(syncTimerRef.current);
          }
          syncTimerRef.current = setTimeout(() => {
            void pushToDrive(next, false);
          }, 800);
        }
        return next;
      });
    },
    [hasDriveTarget, isAuthenticated, pushToDrive],
  );

  const addTransaction = useCallback(
    (tx: Omit<Transaction, 'id'> & { id?: string }) => {
      const newTx: Transaction = {
        ...tx,
        id: tx.id || generateId(),
        symbol: tx.symbol.trim().toUpperCase(),
      };
      commitDb((prev) => ({
        ...prev,
        transactions: [...prev.transactions, newTx],
      }));
    },
    [commitDb],
  );

  const updateTransaction = useCallback(
    (tx: Transaction) => {
      commitDb((prev) => ({
        ...prev,
        transactions: prev.transactions.map((item) =>
          item.id === tx.id ? { ...tx, symbol: tx.symbol.trim().toUpperCase() } : item,
        ),
      }));
    },
    [commitDb],
  );

  const deleteTransaction = useCallback(
    (id: string) => {
      commitDb((prev) => ({
        ...prev,
        transactions: prev.transactions.filter((item) => item.id !== id),
      }));
    },
    [commitDb],
  );

  const updateSettings = useCallback(
    (settings: Settings) => {
      commitDb((prev) => ({
        ...prev,
        settings,
      }));
    },
    [commitDb],
  );

  const updateMarketPrice = useCallback(
    (symbol: string, price: number) => {
      const key = symbol.trim().toUpperCase();
      commitDb((prev) => {
        const nextPrices = { ...prev.marketPrices };
        if (price > 0) {
          nextPrices[key] = price;
        } else {
          delete nextPrices[key];
        }
        return {
          ...prev,
          marketPrices: nextPrices,
        };
      });
    },
    [commitDb],
  );

  const importData = useCallback(
    (
      incoming: Partial<StockNotebookDB> & { transactions: Transaction[] },
      mode: 'replace' | 'merge',
    ) => {
      let candidateTransactions: Transaction[];
      if (mode === 'replace') {
        candidateTransactions = incoming.transactions;
      } else {
        const map = new Map<string, Transaction>();
        for (const item of db.transactions) {
          map.set(item.id, item);
        }
        for (const item of incoming.transactions) {
          map.set(item.id, item);
        }
        candidateTransactions = Array.from(map.values());
      }

      const candidateAll = [
        ...candidateTransactions,
        ...generateAutoDividendTransactions(candidateTransactions, dividendsBySymbol),
      ];
      const affectedSymbols = new Set(
        incoming.transactions.map((tx) => tx.symbol.trim().toUpperCase()).filter(Boolean),
      );
      for (const sym of affectedSymbols) {
        const check = validateSymbolTimeline(candidateAll, sym);
        if (!check.valid) {
          throw new Error(
            check.errorMessage || `匯入資料違反 ${sym} 持股時間軸（賣出股數超出持有股數）`,
          );
        }
      }

      for (const tx of incoming.transactions) {
        const sym = tx.symbol.trim().toUpperCase();
        if (sym) {
          fetchedSymbolsRef.current.delete(sym);
        }
      }
      commitDb((prev) => ({
        ...prev,
        transactions: candidateTransactions,
        settings:
          mode === 'replace' ? (incoming.settings ?? prev.settings) : prev.settings,
        marketPrices:
          mode === 'replace'
            ? (incoming.marketPrices ?? prev.marketPrices)
            : { ...prev.marketPrices, ...(incoming.marketPrices ?? {}) },
      }));
    },
    [commitDb, db.transactions, dividendsBySymbol],
  );

  const loadSampleData = useCallback(() => {
    const sample = createSampleDB();
    commitDb(() => sample);
  }, [commitDb]);

  const clearAllData = useCallback(() => {
    const empty = createEmptyDB();
    commitDb(() => empty);
  }, [commitDb]);

  const syncNow = useCallback(
    async (force = false) => {
      await pushToDrive(db, force);
    },
    [db, pushToDrive],
  );

  const resolveConflictUseRemote = useCallback(() => {
    if (!conflictRemoteDb) return;
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    const restored: StockNotebookDB = {
      version: conflictRemoteDb.version ?? 1,
      updatedAt: conflictRemoteDb.updatedAt ?? new Date().toISOString(),
      transactions: conflictRemoteDb.transactions ?? [],
      settings: { ...DEFAULT_SETTINGS, ...(conflictRemoteDb.settings ?? {}) },
      marketPrices: conflictRemoteDb.marketPrices ?? {},
    };
    setDb(restored);
    saveLocalDB(restored);
    setLastSyncedAt(restored.updatedAt);
    setConflictRemoteDb(null);
    setSyncError(null);
    setSyncStatus('synced');
  }, [conflictRemoteDb]);

  const resolveConflictUseLocal = useCallback(async () => {
    await pushToDrive(db, true);
  }, [db, pushToDrive]);

  const signOutAndClear = useCallback(async () => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    clearLocalUserData();
    setDb(createEmptyDB());
    setDividendsBySymbol({});
    setLivePrices({});
    setSelectedDriveFileId('');
    setDriveFileId(null);
    setDriveFileName(null);
    setLastSyncedAt(null);
    setConflictRemoteDb(null);
    setSyncError(null);
    setSyncStatus('local');
    setBackupConfig(null);
    setBackupFiles([]);
    setBackupError(null);
    setBackupStatus('disabled');
    backupOpSeqRef.current += 1;
    attemptedBackupKeyRef.current = null;
    fetchedBackupFolderRef.current = null;
    await signOut();
  }, []);

  const refreshBackupListForFolder = useCallback(
    async (folderId: string) => {
      if (!isAuthenticated || !folderId) return;
      const opSeq = backupOpSeqRef.current;
      try {
        const res = await fetch(
          `/api/drive/backup?folderId=${encodeURIComponent(folderId)}`,
          { cache: 'no-store' },
        );
        if (backupOpSeqRef.current !== opSeq) return;
        if (!res.ok) {
          const err = (await res.json()) as { error?: string };
          throw new Error(err.error || '無法讀取備份列表');
        }
        const payload = (await res.json()) as {
          folderId: string;
          folderName?: string;
          backups?: DriveBackupFile[];
        };
        if (backupOpSeqRef.current !== opSeq) return;
        setBackupFiles(payload.backups ?? []);
        setBackupError(null);
        setBackupConfig((prev) => {
          if (!prev || prev.folderId !== payload.folderId) return prev;
          if (!payload.folderName || payload.folderName === prev.folderName) return prev;
          const updated: AutoBackupConfig = {
            ...prev,
            folderName: payload.folderName,
          };
          saveDriveBackupConfig(updated);
          return updated;
        });
      } catch (err) {
        if (backupOpSeqRef.current !== opSeq) return;
        setBackupError(
          err instanceof Error ? err.message : '讀取 Google Drive 備份列表失敗',
        );
      }
    },
    [isAuthenticated],
  );

  const refreshBackupList = useCallback(async () => {
    if (!backupConfig?.folderId) return;
    await refreshBackupListForFolder(backupConfig.folderId);
  }, [backupConfig?.folderId, refreshBackupListForFolder]);

  const executeBackup = useCallback(
    async (
      folderId: string,
      folderName: string,
      dbSnapshot: StockNotebookDB,
      force: boolean,
    ) => {
      if (!isAuthenticated || !folderId) return;
      const opSeq = backupOpSeqRef.current;
      setBackupStatus('backing_up');
      setBackupError(null);
      try {
        const month = getCurrentBackupMonth();
        const res = await fetch('/api/drive/backup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            folderId,
            month,
            data: dbSnapshot,
            force,
          }),
        });
        if (backupOpSeqRef.current !== opSeq) return;
        if (!res.ok) {
          const err = (await res.json()) as { error?: string };
          throw new Error(err.error || 'Google Drive 備份失敗');
        }
        const result = (await res.json()) as {
          folderId: string;
          folderName: string;
          month: string;
          backupAt: string;
          backups: DriveBackupFile[];
        };
        if (backupOpSeqRef.current !== opSeq) return;
        const updatedConfig: AutoBackupConfig = {
          folderId: result.folderId || folderId,
          folderName: result.folderName || folderName,
          lastBackupMonth: result.month,
          lastBackupAt: result.backupAt,
        };
        setBackupConfig(updatedConfig);
        saveDriveBackupConfig(updatedConfig);
        setBackupFiles(result.backups ?? []);
        setBackupStatus('backed_up');
        setBackupError(null);
      } catch (err) {
        if (backupOpSeqRef.current !== opSeq) return;
        setBackupStatus('error');
        setBackupError(
          err instanceof Error ? err.message : 'Google Drive 自動備份失敗',
        );
      }
    },
    [isAuthenticated],
  );

  const pickBackupFolder = useCallback(async () => {
    if (!isAuthenticated) return;
    setBackupError(null);
    try {
      const picked = await openGoogleDriveFolderPicker();
      if (!picked) return;
      const isSameFolder = backupConfig?.folderId === picked.folderId;
      const nextConfig: AutoBackupConfig = {
        folderId: picked.folderId,
        folderName: picked.folderName,
        lastBackupMonth: isSameFolder ? backupConfig?.lastBackupMonth ?? null : null,
        lastBackupAt: isSameFolder ? backupConfig?.lastBackupAt ?? null : null,
      };
      backupOpSeqRef.current += 1;
      attemptedBackupKeyRef.current = null;
      fetchedBackupFolderRef.current = picked.folderId;
      setBackupConfig(nextConfig);
      saveDriveBackupConfig(nextConfig);
      setBackupStatus(nextConfig.lastBackupMonth ? 'backed_up' : 'idle');

      const monthNow = getCurrentBackupMonth();
      setCurrentBackupMonth(monthNow);
      if (!shouldRunMonthlyBackup(nextConfig, monthNow, db.transactions.length)) {
        await refreshBackupListForFolder(picked.folderId);
      }
    } catch (err) {
      setBackupStatus('error');
      setBackupError(
        err instanceof Error ? err.message : '無法開啟 Google Drive 資料夾選取視窗',
      );
    }
  }, [backupConfig, db.transactions.length, isAuthenticated, refreshBackupListForFolder]);

  const clearBackupFolder = useCallback(() => {
    backupOpSeqRef.current += 1;
    saveDriveBackupConfig(null);
    setBackupConfig(null);
    setBackupFiles([]);
    setBackupError(null);
    setBackupStatus('disabled');
    attemptedBackupKeyRef.current = null;
    fetchedBackupFolderRef.current = null;
  }, []);

  const runBackupNow = useCallback(async () => {
    if (!isAuthenticated || !backupConfig?.folderId || db.transactions.length === 0) {
      return;
    }
    await executeBackup(backupConfig.folderId, backupConfig.folderName, db, true);
  }, [backupConfig, db, executeBackup, isAuthenticated]);

  // Refresh current backup month when tab/PWA returns to foreground
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const latestMonth = getCurrentBackupMonth();
        setCurrentBackupMonth((prev) => (prev === latestMonth ? prev : latestMonth));
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Fetch existing backup list when authenticated with a configured folder
  useEffect(() => {
    if (!hydrated || !configLoaded || !isAuthenticated || !backupConfig?.folderId) {
      return;
    }
    if (fetchedBackupFolderRef.current === backupConfig.folderId) {
      return;
    }
    fetchedBackupFolderRef.current = backupConfig.folderId;
    void refreshBackupListForFolder(backupConfig.folderId);
  }, [backupConfig?.folderId, configLoaded, hydrated, isAuthenticated, refreshBackupListForFolder]);

  // Automatically run monthly backup when a backup folder is configured
  useEffect(() => {
    if (!hydrated || !configLoaded || !isAuthenticated || !backupConfig?.folderId) {
      return;
    }
    if (hasDriveTarget && (!initialDrivePullSettled || syncStatus !== 'synced')) {
      return;
    }
    if (!shouldRunMonthlyBackup(backupConfig, currentBackupMonth, db.transactions.length)) {
      return;
    }
    const attemptKey = `${backupConfig.folderId}:${currentBackupMonth}`;
    if (attemptedBackupKeyRef.current === attemptKey) {
      return;
    }
    attemptedBackupKeyRef.current = attemptKey;
    void executeBackup(backupConfig.folderId, backupConfig.folderName, db, false);
  }, [
    backupConfig,
    configLoaded,
    currentBackupMonth,
    db,
    executeBackup,
    hasDriveTarget,
    hydrated,
    initialDrivePullSettled,
    isAuthenticated,
    syncStatus,
  ]);

  const fetchDividendsForSymbols = useCallback(async (symbols: string[]) => {
    if (symbols.length === 0) return;
    for (const sym of symbols) {
      inFlightSymbolsRef.current.add(sym);
    }
    setDividendsLoading(true);
    try {
      const entries = await Promise.all(
        symbols.map(async (sym) => {
          try {
            const res = await fetch(`/api/stock/dividends?symbol=${encodeURIComponent(sym)}`);
            if (!res.ok) return [sym, null] as const;
            const json = (await res.json()) as { dividends?: DividendEvent[] };
            return [sym, json.dividends ?? []] as const;
          } catch {
            return [sym, null] as const;
          }
        }),
      );

      setDividendsBySymbol((prev) => {
        const next = { ...prev };
        for (const [sym, events] of entries) {
          if (events !== null) {
            next[sym] = events;
            fetchedSymbolsRef.current.add(sym);
          }
        }
        saveDividendCache(next);
        return next;
      });
    } finally {
      for (const sym of symbols) {
        inFlightSymbolsRef.current.delete(sym);
      }
      setDividendsLoading(false);
    }
  }, []);

  // Automatically fetch online dividend events for any new symbols in transactions
  useEffect(() => {
    if (!hydrated) return;
    const symbols = Array.from(
      new Set(
        db.transactions
          .map((tx) => tx.symbol.trim().toUpperCase())
          .filter(Boolean),
      ),
    );
    const missing = symbols.filter(
      (sym) => !fetchedSymbolsRef.current.has(sym) && !inFlightSymbolsRef.current.has(sym),
    );
    if (missing.length === 0) return;
    void fetchDividendsForSymbols(missing);
  }, [db.transactions, fetchDividendsForSymbols, hydrated]);

  const refreshDividends = useCallback(async () => {
    const symbols = Array.from(
      new Set(
        db.transactions
          .map((tx) => tx.symbol.trim().toUpperCase())
          .filter(Boolean),
      ),
    );
    for (const sym of symbols) {
      fetchedSymbolsRef.current.add(sym);
    }
    await fetchDividendsForSymbols(symbols);
  }, [db.transactions, fetchDividendsForSymbols]);

  const fetchPricesForSymbols = useCallback(
    async (symbols: string[], forceRefresh = false): Promise<Record<string, number>> => {
      if (symbols.length === 0) return {};
      setPricesLoading(true);
      const updatedMap: Record<string, number> = {};
      try {
        const entries = await Promise.all(
          symbols.map(async (sym) => {
            try {
              const query = forceRefresh ? '&refresh=1' : '';
              const res = await fetch(
                `/api/stock/info?symbol=${encodeURIComponent(sym)}${query}`,
                { cache: 'no-store' },
              );
              if (!res.ok) return [sym, null] as const;
              const json = (await res.json()) as StockInfoResult;
              return [sym, json.price] as const;
            } catch {
              return [sym, null] as const;
            } finally {
              inFlightPriceSymbolsRef.current.delete(sym);
            }
          }),
        );

        setLivePrices((prev) => {
          const next = { ...prev };
          for (const [sym, price] of entries) {
            if (typeof price === 'number' && price > 0) {
              next[sym] = price;
              updatedMap[sym] = price;
            }
          }
          saveLivePricesCache(next);
          return next;
        });
      } finally {
        setPricesLoading(false);
      }
      return updatedMap;
    },
    [],
  );

  const autoDividends = useMemo(
    () => generateAutoDividendTransactions(db.transactions, dividendsBySymbol),
    [db.transactions, dividendsBySymbol],
  );

  const allTransactions = useMemo(
    () => [...db.transactions, ...autoDividends],
    [autoDividends, db.transactions],
  );

  const heldSymbols = useMemo(() => {
    const shareMap = new Map<string, number>();
    for (const tx of allTransactions) {
      const sym = tx.symbol.trim().toUpperCase();
      if (!sym) continue;
      const cur = shareMap.get(sym) ?? 0;
      if (tx.type === 'BUY' || tx.type === 'STOCK_DIVIDEND') {
        shareMap.set(sym, cur + tx.shares);
      } else if (tx.type === 'SELL') {
        shareMap.set(sym, Math.max(0, cur - tx.shares));
      }
    }
    return Array.from(shareMap.entries())
      .filter(([, shares]) => shares > 0)
      .map(([sym]) => sym);
  }, [allTransactions]);

  // Automatically fetch live prices only for currently held symbols
  useEffect(() => {
    if (!hydrated || !configLoaded) return;
    if (googleAuthConfigured && !isAuthenticated) return;
    const missing = heldSymbols.filter(
      (sym) =>
        !fetchedPriceSymbolsRef.current.has(sym) &&
        !inFlightPriceSymbolsRef.current.has(sym),
    );
    if (missing.length === 0) return;
    for (const sym of missing) {
      fetchedPriceSymbolsRef.current.add(sym);
      inFlightPriceSymbolsRef.current.add(sym);
    }
    void fetchPricesForSymbols(missing, false);
  }, [configLoaded, fetchPricesForSymbols, googleAuthConfigured, heldSymbols, hydrated, isAuthenticated]);

  const refreshPrices = useCallback(async () => {
    for (const sym of heldSymbols) {
      fetchedPriceSymbolsRef.current.add(sym);
    }
    const fetched = await fetchPricesForSymbols(heldSymbols, true);
    const fetchedKeys = Object.keys(fetched);
    if (fetchedKeys.length > 0) {
      commitDb((prev) => {
        const nextMarketPrices = { ...prev.marketPrices };
        let changed = false;
        for (const sym of fetchedKeys) {
          if (sym in nextMarketPrices) {
            delete nextMarketPrices[sym];
            changed = true;
          }
        }
        return changed ? { ...prev, marketPrices: nextMarketPrices } : prev;
      });
    }
  }, [commitDb, fetchPricesForSymbols, heldSymbols]);

  const effectiveMarketPrices = useMemo(
    () => ({ ...db.marketPrices, ...livePrices }),
    [db.marketPrices, livePrices],
  );

  const portfolio = useMemo(
    () => calculatePortfolio(allTransactions, effectiveMarketPrices, db.settings),
    [allTransactions, db.settings, effectiveMarketPrices],
  );

  const authReady = hydrated && configLoaded && sessionStatus !== 'loading';

  const value: NotebookContextValue = {
    db,
    allTransactions,
    portfolio,
    syncStatus,
    syncError,
    lastSyncedAt,
    googleAuthConfigured,
    googlePickerConfigured,
    defaultDriveFileConfigured,
    authReady,
    authError: session?.error ?? null,
    isAuthenticated,
    userEmail: session?.user?.email ?? null,
    conflictRemoteDb,
    activeDriveFileId: driveFileId,
    activeDriveFileName: driveFileName,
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
    refreshBackupList,
    dividendsLoading,
    autoDividendCount: autoDividends.length,
    refreshDividends,
    livePrices,
    effectiveMarketPrices,
    pricesLoading,
    refreshPrices,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    updateSettings,
    updateMarketPrice,
    importData,
    loadSampleData,
    clearAllData,
    syncNow,
    resolveConflictUseRemote,
    resolveConflictUseLocal,
    signOutAndClear,
  };

  return <NotebookContext.Provider value={value}>{children}</NotebookContext.Provider>;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <NotebookProviderInner>{children}</NotebookProviderInner>
    </SessionProvider>
  );
}

export function useNotebook(): NotebookContextValue {
  const ctx = useContext(NotebookContext);
  if (!ctx) {
    throw new Error('useNotebook must be used within Providers');
  }
  return ctx;
}
