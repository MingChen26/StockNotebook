import { getToken } from 'next-auth/jwt';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthSecret, isGoogleAuthConfigured } from '@/lib/auth';
import { isValidStockSymbol, lookupStockInfo } from '@/lib/twStockApi';

export async function GET(request: NextRequest) {
  if (isGoogleAuthConfigured()) {
    const token = await getToken({ req: request, secret: getAuthSecret() });
    if (!token || token.error) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  const symbol = request.nextUrl.searchParams.get('symbol')?.trim().toUpperCase() ?? '';
  if (!symbol) {
    return NextResponse.json({ error: '請提供股票代號' }, { status: 400 });
  }
  if (!isValidStockSymbol(symbol)) {
    return NextResponse.json({ error: '股票代號格式無效' }, { status: 400 });
  }

  const refresh = request.nextUrl.searchParams.get('refresh') === '1';
  const info = await lookupStockInfo(symbol, refresh);
  if (!info) {
    return NextResponse.json({ error: '查無此股票代號' }, { status: 404 });
  }

  return NextResponse.json(info);
}
