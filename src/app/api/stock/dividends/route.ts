import { NextRequest, NextResponse } from 'next/server';
import { fetchStockDividends } from '@/lib/twStockApi';

export async function GET(request: NextRequest) {
  const symbol = request.nextUrl.searchParams.get('symbol')?.trim().toUpperCase() ?? '';
  if (!symbol) {
    return NextResponse.json({ error: '請提供股票代號' }, { status: 400 });
  }

  const dividends = await fetchStockDividends(symbol);
  return NextResponse.json({
    symbol,
    dividends,
  });
}
