import { getToken } from 'next-auth/jwt';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthSecret } from '@/lib/auth';
import {
  createDbFileInDrive,
  DriveFileAccessError,
  readDbFromDrive,
  writeDbToDrive,
} from '@/lib/googleDrive';
import { createEmptyDB } from '@/lib/storage';
import type { StockNotebookDB } from '@/types/stock';

function isValidDbPayload(data: unknown): data is StockNotebookDB {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const candidate = data as Partial<StockNotebookDB>;
  return (
    Array.isArray(candidate.transactions) &&
    typeof candidate.updatedAt === 'string' &&
    candidate.updatedAt.length > 0
  );
}

export async function GET(request: NextRequest) {
  const token = await getToken({ req: request, secret: getAuthSecret() });
  if (!token?.accessToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (token.error) {
    return NextResponse.json({ error: token.error }, { status: 401 });
  }

  try {
    const requestedFileId = request.nextUrl.searchParams.get('fileId');
    const { fileId, fileName, data } = await readDbFromDrive(
      token.accessToken,
      requestedFileId,
    );
    if (!data) {
      const initialDb = createEmptyDB();
      const created = await writeDbToDrive(
        token.accessToken,
        initialDb,
        fileId,
      );
      return NextResponse.json({
        fileId: created.fileId,
        fileName: created.fileName,
        data: initialDb,
      });
    }
    return NextResponse.json({ fileId, fileName, data });
  } catch (err) {
    if (err instanceof DriveFileAccessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const message = err instanceof Error ? err.message : 'Failed to read Google Drive';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const token = await getToken({ req: request, secret: getAuthSecret() });
  if (!token?.accessToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (token.error) {
    return NextResponse.json({ error: token.error }, { status: 401 });
  }

  try {
    const payload = (await request.json()) as {
      data?: unknown;
      fileId?: string | null;
      lastSyncedAt?: string | null;
      force?: boolean;
    };

    if (!isValidDbPayload(payload.data)) {
      return NextResponse.json({ error: 'Invalid database payload' }, { status: 400 });
    }

    const remote = await readDbFromDrive(token.accessToken, payload.fileId);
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
      token.accessToken,
      payload.data,
      remote.fileId,
    );
    return NextResponse.json(saved);
  } catch (err) {
    if (err instanceof DriveFileAccessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    const message = err instanceof Error ? err.message : 'Failed to write Google Drive';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const token = await getToken({ req: request, secret: getAuthSecret() });
  if (!token?.accessToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (token.error) {
    return NextResponse.json({ error: token.error }, { status: 401 });
  }

  try {
    const payload = (await request.json().catch(() => ({}))) as {
      data?: unknown;
      fileName?: string;
    };
    const dbToSave = isValidDbPayload(payload.data)
      ? payload.data
      : createEmptyDB();
    const fileName =
      typeof payload.fileName === 'string' && payload.fileName.trim()
        ? payload.fileName.trim()
        : 'stock_notebook_db.json';

    const created = await createDbFileInDrive(
      token.accessToken,
      dbToSave,
      fileName,
    );
    return NextResponse.json(created);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create Google Drive file';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
