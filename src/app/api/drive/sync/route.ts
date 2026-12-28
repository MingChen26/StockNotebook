import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { readDbFromDrive, writeDbToDrive } from '@/lib/googleDrive';
import { createEmptyDB } from '@/lib/storage';
import type { StockNotebookDB } from '@/types/stock';

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.error) {
    return NextResponse.json({ error: session.error }, { status: 401 });
  }

  try {
    const { fileId, data } = await readDbFromDrive(session.accessToken);
    if (!data) {
      const initialDb = createEmptyDB();
      const created = await writeDbToDrive(session.accessToken, initialDb, null);
      return NextResponse.json({
        fileId: created.fileId,
        data: initialDb,
      });
    }
    return NextResponse.json({ fileId, data });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to read Google Drive';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.error) {
    return NextResponse.json({ error: session.error }, { status: 401 });
  }

  try {
    const payload = (await request.json()) as {
      data?: StockNotebookDB;
      fileId?: string | null;
      lastSyncedAt?: string | null;
      force?: boolean;
    };

    if (!payload.data) {
      return NextResponse.json({ error: 'Missing database payload' }, { status: 400 });
    }

    const remote = await readDbFromDrive(session.accessToken);
    if (
      !payload.force &&
      remote.data?.updatedAt &&
      payload.lastSyncedAt &&
      new Date(remote.data.updatedAt).getTime() > new Date(payload.lastSyncedAt).getTime()
    ) {
      return NextResponse.json(
        {
          error: 'Conflict detected: remote data is newer',
          remoteData: remote.data,
          fileId: remote.fileId,
        },
        { status: 409 },
      );
    }

    const saved = await writeDbToDrive(
      session.accessToken,
      payload.data,
      remote.fileId ?? payload.fileId ?? null,
    );
    return NextResponse.json(saved);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to write Google Drive';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
