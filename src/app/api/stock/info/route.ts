import { NextRequest, NextResponse } from 'next/server';
import { lookupStockInfo } from '@/lib/twStockApi';

export async function GET(request: NextRequest) {
  const symbol = request.nextUrl.searchParams.get('symbol')?.trim().toUpperCase() ?? '';
  if (!symbol) {
    return NextResponse.json({ error: '請提供股票代號' }, { status: 400 });
  }

  const info = await lookupStockInfo(symbol);
  if (!info) {
    return NextResponse.json({ error: '查無此股票代號' }, { status: 404 });
  }

  return NextResponse.json(info);
}
