'use client';

import React from 'react';
import { signIn, signOut } from 'next-auth/react';
import {
  BookOpen,
  Cloud,
  CloudOff,
  AlertTriangle,
  RefreshCw,
  Plus,
  LayoutDashboard,
  ListOrdered,
  Settings as SettingsIcon,
  LogIn,
  LogOut,
} from 'lucide-react';
import { useNotebook } from './Providers';
import { saveSelectedDriveFileId } from '@/lib/storage';

export type ActiveTab = 'dashboard' | 'history' | 'settings';

interface NavbarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  onOpenAddModal: () => void;
}

export function Navbar({ activeTab, onTabChange, onOpenAddModal }: NavbarProps) {
  const {
    syncStatus,
    syncError,
    googleAuthConfigured,
    isAuthenticated,
    userEmail,
    syncNow,
  } = useNotebook();

  const renderSyncBadge = () => {
    if (!isAuthenticated) {
      return (
        <span
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600"
          title={
            googleAuthConfigured
              ? '目前使用本機儲存 (localStorage)，登入後可同步至 Google Drive'
              : '尚未設定 GOOGLE_CLIENT_ID，目前使用本機儲存模式'
          }
        >
          <CloudOff className="h-3.5 w-3.5 text-slate-500" />
          本機模式
        </span>
      );
    }

    if (syncStatus === 'local') {
      return (
        <button
          type="button"
          onClick={() => onTabChange('settings')}
          className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
          title="點擊前往設定選擇或建立 Google Drive 同步檔案"
        >
          <CloudOff className="h-3.5 w-3.5 text-amber-600" />
          尚未選擇雲端檔案
        </button>
      );
    }

    if (syncStatus === 'syncing') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700">
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          同步中...
        </span>
      );
    }

    if (syncStatus === 'conflict' || syncStatus === 'error') {
      return (
        <button
          type="button"
          onClick={() => onTabChange('settings')}
          className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100"
          title={syncError ?? '同步異常，點擊前往設定處理'}
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          {syncStatus === 'conflict' ? '同步衝突' : '同步失敗'}
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => void syncNow(false)}
        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
        title="點擊手動同步至 Google Drive"
      >
        <Cloud className="h-3.5 w-3.5" />
        已同步雲端
      </button>
    );
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: '總覽', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'history', label: '交易明細', icon: <ListOrdered className="h-4 w-4" /> },
    { id: 'settings', label: '設定', icon: <SettingsIcon className="h-4 w-4" /> },
  ];

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900">股票筆記本</h1>
              <p className="text-[11px] font-medium text-slate-500">Stock Notebook</p>
            </div>
          </div>

          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {renderSyncBadge()}

          {googleAuthConfigured && (
            isAuthenticated ? (
              <button
                type="button"
                onClick={() => {
                  saveSelectedDriveFileId('');
                  void signOut();
                }}
                className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:inline-flex"
                title={userEmail ?? '登出 Google 帳號'}
              >
                <LogOut className="h-3.5 w-3.5" />
                登出
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signIn('google')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogIn className="h-3.5 w-3.5" />
                Google 登入同步
              </button>
            )
          )}

          <button
            type="button"
            onClick={onOpenAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            新增交易
          </button>
        </div>
      </div>
      </header>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="手機版導覽列"
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              className={`flex flex-1 flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold transition-colors ${
                active ? 'text-blue-600' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
