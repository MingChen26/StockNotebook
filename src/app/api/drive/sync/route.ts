import { getToken } from 'next-auth/jwt';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthSecret, isSameOriginRequest } from '@/lib/auth';
import {
  createDbFileInDrive,
  DriveFileAccessError,
  readDbFromDrive,
  sanitizeDriveFileName,
  writeDbToDrive,
} from '@/lib/googleDrive';
import { createEmptyDB } from '@/lib/storage';
import type { StockNotebookDB } from '@/types/stock';

const MAX_SYNC_PAYLOAD_BYTES = 5 * 1024 * 1024;
const MAX_TRANSACTION_COUNT = 20000;

function isValidDbPayload(data: unknown): data is StockNotebookDB {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const candidate = data as Partial<StockNotebookDB>;
  if (
    !Array.isArray(candidate.transactions) ||
    candidate.transactions.length > MAX_TRANSACTION_COUNT ||
    typeof candidate.updatedAt !== 'string' ||
    candidate.updatedAt.length === 0
  ) {
    return false;
  }
  return candidate.transactions.every((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const tx = item as unknown as Record<string, unknown>;
    return (
      typeof tx.id === 'string' &&
      typeof tx.date === 'string' &&
      typeof tx.symbol === 'string' &&
      typeof tx.type === 'string'
    );
  });
}

async function readJsonBodyWithLimit<T>(
  request: NextRequest,
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const raw = await request.text();
  if (raw.length > MAX_SYNC_PAYLOAD_BYTES) {
    return { ok: false, status: 413, error: 'Synchronization payload too large' };
  }
  if (!raw.trim()) {
    return { ok: true, data: {} as T };
  }
  try {
    return { ok: true, data: JSON.parse(raw) as T };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON request body' };
  }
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
    console.error('[drive/sync GET] error:', err);
    return NextResponse.json({ error: '讀取 Google Drive 失敗，請稍後再試' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const token = await getToken({ req: request, secret: getAuthSecret() });
  if (!token?.accessToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (token.error) {
    return NextResponse.json({ error: token.error }, { status: 401 });
  }

  try {
    const parsedBody = await readJsonBodyWithLimit<{
      data?: unknown;
      fileId?: string | null;
      lastSyncedAt?: string | null;
      force?: boolean;
    }>(request);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { error: parsedBody.error },
        { status: parsedBody.status },
      );
    }
    const payload = parsedBody.data;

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
    console.error('[drive/sync PUT] error:', err);
    return NextResponse.json({ error: '寫入 Google Drive 失敗，請稍後再試' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const token = await getToken({ req: request, secret: getAuthSecret() });
  if (!token?.accessToken) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (token.error) {
    return NextResponse.json({ error: token.error }, { status: 401 });
  }

  try {
    const parsedBody = await readJsonBodyWithLimit<{
      data?: unknown;
      fileName?: string;
    }>(request);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { error: parsedBody.error },
        { status: parsedBody.status },
      );
    }
    const payload = parsedBody.data;
    const dbToSave = isValidDbPayload(payload.data)
      ? payload.data
      : createEmptyDB();
    const fileName = sanitizeDriveFileName(
      typeof payload.fileName === 'string' ? payload.fileName : '',
    );

    const created = await createDbFileInDrive(
      token.accessToken,
      dbToSave,
      fileName,
    );
    return NextResponse.json(created);
  } catch (err) {
    if (err instanceof DriveFileAccessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[drive/sync POST] error:', err);
    return NextResponse.json({ error: '建立 Google Drive 檔案失敗，請稍後再試' }, { status: 500 });
  }
}
