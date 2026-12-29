'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Fingerprint, Lock, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  enrollBiometricLock,
  isAppLockAutoRelockSuppressed,
  isBiometricLockSupported,
  isPwaStandalone,
  loadAppLockConfig,
  verifyBiometricLock,
  type AppLockConfig,
} from '@/lib/appLock';
import { useNotebook } from './Providers';

type GateStatus = 'checking' | 'setup' | 'locked' | 'unlocked';

export const APP_LOCK_CHANGED_EVENT = 'stock-notebook-applock-changed';

export function AppLockGate({ children }: { children: React.ReactNode }) {
  const { userEmail, googleAuthConfigured, isAuthenticated, signOutAndClear } =
    useNotebook();
  const [status, setStatus] = useState<GateStatus>('checking');
  const [config, setConfig] = useState<AppLockConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hiddenAtRef = useRef<number | null>(null);

  const evaluateLockState = useCallback(async () => {
    const cfg = loadAppLockConfig();
    setConfig(cfg);

    if (cfg?.enabled && cfg.credentialId) {
      setStatus((prev) => (prev === 'unlocked' ? 'unlocked' : 'locked'));
      return;
    }

    const pwa = isPwaStandalone();
    if (pwa) {
      const supported = await isBiometricLockSupported();
      if (supported) {
        setStatus('setup');
        return;
      }
    }

    setStatus('unlocked');
  }, []);

  useEffect(() => {
    void evaluateLockState();

    const onConfigChanged = () => {
      const cfg = loadAppLockConfig();
      setConfig(cfg);
      if (cfg?.enabled && cfg.credentialId) {
        setStatus('unlocked');
      } else {
        setStatus('unlocked');
      }
    };

    window.addEventListener(APP_LOCK_CHANGED_EVENT, onConfigChanged);
    return () => {
      window.removeEventListener(APP_LOCK_CHANGED_EVENT, onConfigChanged);
    };
  }, [evaluateLockState]);

  useEffect(() => {
    const onVisibilityChange = () => {
      const cfg = loadAppLockConfig();
      if (!cfg?.enabled || !cfg.credentialId) return;

      if (document.visibilityState === 'hidden') {
        if (isAppLockAutoRelockSuppressed()) {
          return;
        }
        if ((cfg.reLockDelayMs ?? 0) === 0) {
          hiddenAtRef.current = null;
          setConfig(cfg);
          setError(null);
          setStatus('locked');
          return;
        }
        hiddenAtRef.current = Date.now();
        return;
      }

      if (document.visibilityState === 'visible') {
        if (isAppLockAutoRelockSuppressed()) {
          hiddenAtRef.current = null;
          return;
        }
        const hiddenAt = hiddenAtRef.current;
        hiddenAtRef.current = null;
        if (hiddenAt !== null && Date.now() - hiddenAt >= (cfg.reLockDelayMs ?? 0)) {
          setConfig(cfg);
          setError(null);
          setStatus('locked');
        }
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const handleEnroll = async () => {
    setBusy(true);
    setError(null);
    try {
      const enrolled = await enrollBiometricLock(userEmail || 'Stock Notebook');
      setConfig(enrolled);
      hiddenAtRef.current = null;
      setStatus('unlocked');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : '無法啟用生物辨識／手機密碼鎖，請確認裝置已設定螢幕鎖定並重試',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async () => {
    if (!config) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await verifyBiometricLock(config);
      if (ok) {
        hiddenAtRef.current = null;
        setStatus('unlocked');
      } else {
        setError('驗證未通過，請再試一次');
      }
    } catch {
      setError('已取消驗證或驗證失敗，請再試一次');
    } finally {
      setBusy(false);
    }
  };

  if (status === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
          <RefreshCw className="h-4 w-4 animate-spin text-blue-600" />
          安全驗證中...
        </div>
      </div>
    );
  }

  if (status === 'setup') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-sm">
            <Fingerprint className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">啟用 App 安全鎖</h1>
          <p className="mt-2 text-sm text-slate-600">
            為了保護您的投資資料，首次於手機 App 開啟時請綁定本機生物辨識（Face ID／指紋）或手機密碼。
          </p>
          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleEnroll()}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-slate-800 disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            {busy ? '設定中...' : '啟用生物辨識／手機密碼鎖'}
          </button>
        </div>
      </div>
    );
  }

  if (status === 'locked') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">股票筆記本已鎖定</h1>
          <p className="mt-2 text-sm text-slate-600">
            請使用手機生物辨識（Face ID／指紋）或解鎖密碼開啟
          </p>
          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleUnlock()}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:opacity-50"
          >
            <Fingerprint className="h-4 w-4" />
            {busy ? '驗證中...' : '使用生物辨識／手機密碼解鎖'}
          </button>

          {googleAuthConfigured && isAuthenticated && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void signOutAndClear()}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              無法解鎖？登出並清除本機資料
            </button>
          )}
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
