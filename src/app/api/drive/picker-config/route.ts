import { getToken } from 'next-auth/jwt';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthSecret, getGoogleAppId, isSameOriginRequest } from '@/lib/auth';

export async function GET(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const token = await getToken({ req: request, secret: getAuthSecret() });
  if (!token?.accessToken || token.error) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const apiKey = process.env.GOOGLE_API_KEY?.trim() ?? '';
  const appId = getGoogleAppId();
  if (!apiKey || !appId) {
    return NextResponse.json(
      { error: '尚未設定 GOOGLE_API_KEY，無法開啟 Google 選檔視窗' },
      { status: 400 },
    );
  }

  return NextResponse.json(
    {
      accessToken: token.accessToken,
      apiKey,
      appId,
    },
    {
      headers: {
        'Cache-Control': 'no-store, private',
      },
    },
  );
}
