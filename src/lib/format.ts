export function formatCurrency(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('zh-TW', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

export function formatSignedCurrency(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  const prefix = safe > 0 ? '+' : '';
  return `${prefix}${formatCurrency(safe, decimals)}`;
}

export function formatPercent(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  const prefix = safe > 0 ? '+' : '';
  return `${prefix}${safe.toFixed(decimals)}%`;
}

/**
 * Taiwan stock market color convention: red for gain, green for loss.
 */
export function getPnLColorClass(value: number): string {
  if (value > 0.0001) return 'text-rose-600';
  if (value < -0.0001) return 'text-emerald-600';
  return 'text-slate-600';
}

export function getPnLBadgeClass(value: number): string {
  if (value > 0.0001) return 'bg-rose-50 text-rose-700 border-rose-200';
  if (value < -0.0001) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}
