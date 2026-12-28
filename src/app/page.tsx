'use client';

import React, { useState } from 'react';
import { Navbar, type ActiveTab } from '@/components/Navbar';
import { Dashboard } from '@/components/Dashboard';
import { HistoryLedger } from '@/components/HistoryLedger';
import { SettingsView } from '@/components/SettingsView';
import { TransactionModal } from '@/components/TransactionModal';
import { StockDetailModal } from '@/components/StockDetailModal';
import type { HoldingSummary, Transaction } from '@/types/stock';

export default function HomePage() {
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

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onOpenAddModal={openAddModal}
      />

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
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
  );
}
