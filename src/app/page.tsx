'use client';

import React, { useState } from 'react';
import { signIn } from 'next-auth/react';
import { BookOpen, LogIn, RefreshCw } from 'lucide-react';
import { Navbar, type ActiveTab } from '@/components/Navbar';
import { Dashboard } from '@/components/Dashboard';
import { HistoryLedger } from '@/components/HistoryLedger';
import { SettingsView } from '@/components/SettingsView';
import { TransactionModal } from '@/components/TransactionModal';
import { StockDetailModal } from '@/components/StockDetailModal';
import { AppLockGate } from '@/components/AppLockGate';
import { useNotebook } from '@/components/Providers';
import type { HoldingSummary, Transaction } from '@/types/stock';

export default function HomePage() {
  const { authReady, authError, googleAuthConfigured, isAuthenticated } = useNotebook();
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [isTxModalOpen, setIsTxModalOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [selectedHolding, setSelectedHolding] = useState<HoldingSummary | null>(null);
  const [selectedDetailYear, setSelectedDetailYear] = useState<string>('ALL');

  const openAddModal = () => {
    setEditingTransaction(null);
    setIsTxModalOpen(true);
  };

  const openEditModal = (tx: Transaction) => {
    setEditingTransaction(tx);
    setIsTxModalOpen(true);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
          <RefreshCw className="h-4 w-4 animate-spin text-blue-600" />
          載入中...
        </div>
      </div>
    );
  }

  if (googleAuthConfigured && !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm">
            <BookOpen className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-bold text-slate-900">股票筆記本</h1>
          <p className="mt-1 text-xs font-medium text-slate-500">Stock Notebook</p>
          <p className="mt-4 text-sm text-slate-600">
            請先登入您的 Google 帳號，以安全讀取並同步您的 Google Drive 投資紀錄。
          </p>
          {authError && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
              Google 登入授權已過期，請重新登入以繼續同步雲端資料。
            </div>
          )}
          <button
            type="button"
            onClick={() => void signIn('google')}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-slate-800"
          >
            <LogIn className="h-4 w-4" />
            使用 Google 帳號登入
          </button>
        </div>
      </div>
    );
  }

  return (
    <AppLockGate>
      <div className="min-h-screen bg-slate-50">
        <Navbar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onOpenAddModal={openAddModal}
        />

        <main className="mx-auto max-w-7xl px-4 pt-6 pb-24 sm:px-6 md:pb-6">
          {activeTab === 'dashboard' && (
            <Dashboard
              onOpenAddModal={openAddModal}
              onSelectSymbol={(holding, year) => {
                setSelectedHolding(holding);
                setSelectedDetailYear(year);
              }}
            />
          )}
          {activeTab === 'history' && (
            <HistoryLedger onEditTransaction={openEditModal} />
          )}
          {activeTab === 'settings' && <SettingsView />}
        </main>

        <TransactionModal
          isOpen={isTxModalOpen}
          editingTransaction={editingTransaction}
          onClose={() => setIsTxModalOpen(false)}
        />

        <StockDetailModal
          holding={selectedHolding}
          selectedYear={selectedDetailYear}
          onClose={() => setSelectedHolding(null)}
        />
      </div>
    </AppLockGate>
  );
}
