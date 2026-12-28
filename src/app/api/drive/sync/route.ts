import { getServerSession } from 'next-auth';
import { NextRequest, NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { readDbFromDrive, writeDbToDrive } from '@/lib/googleDrive';
import { createEmptyDB } from '@/lib/storage';
import type { StockNotebookDB } from '@/types/stock';

export async function GET(request: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.accessToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.error) {
    return NextResponse.json({ error: session.error }, { status: 401 });
  }

  try {
    const requestedFileId = request.nextUrl.searchParams.get('fileId');
    const { fileId, fileName, data } = await readDbFromDrive(
      session.accessToken,
      requestedFileId,
    );
    if (!data) {
      const initialDb = createEmptyDB();
      const created = await writeDbToDrive(
        session.accessToken,
        initialDb,
        fileId ?? requestedFileId,
      );
      return NextResponse.json({
        fileId: created.fileId,
        fileName: created.fileName,
        data: initialDb,
      });
    }
    return NextResponse.json({ fileId, fileName, data });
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

    const remote = await readDbFromDrive(session.accessToken, payload.fileId);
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
          fileName: remote.fileName,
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
