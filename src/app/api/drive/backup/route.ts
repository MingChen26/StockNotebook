import { getToken } from 'next-auth/jwt';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthSecret, isSameOriginRequest } from '@/lib/auth';
import {
  getCurrentBackupMonth,
  isBackupMonthWithinAllowedRange,
  isValidBackupMonth,
  isValidDriveId,
} from '@/lib/backup';
import {
  DriveFileAccessError,
  listAutoBackupsInFolder,
  runMonthlyAutoBackup,
  verifyDriveFolderAccess,
} from '@/lib/googleDrive';
import type { StockNotebookDB } from '@/types/stock';

const MAX_BACKUP_PAYLOAD_BYTES = 5 * 1024 * 1024;
const MAX_TRANSACTION_COUNT = 20000;
const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, private',
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isValidDbPayload(data: unknown): data is StockNotebookDB {
  if (!isPlainObject(data)) return false;
  const candidate = data as Partial<StockNotebookDB>;
  if (
    !Array.isArray(candidate.transactions) ||
    candidate.transactions.length === 0 ||
    candidate.transactions.length > MAX_TRANSACTION_COUNT ||
    typeof candidate.updatedAt !== 'string' ||
    candidate.updatedAt.length === 0
  ) {
    return false;
  }
  if (candidate.settings !== undefined && !isPlainObject(candidate.settings)) {
    return false;
  }
  if (candidate.marketPrices !== undefined && !isPlainObject(candidate.marketPrices)) {
    return false;
  }
  return candidate.transactions.every((item) => {
    if (!isPlainObject(item)) return false;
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
  if (Buffer.byteLength(raw, 'utf8') > MAX_BACKUP_PAYLOAD_BYTES) {
    return { ok: false, status: 413, error: 'Backup payload too large' };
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

  const folderId = request.nextUrl.searchParams.get('folderId')?.trim() ?? '';
  if (!isValidDriveId(folderId)) {
    return NextResponse.json({ error: '無效的 Google Drive 資料夾 ID' }, { status: 400 });
  }

  try {
    const folder = await verifyDriveFolderAccess(token.accessToken, folderId);
    const backups = await listAutoBackupsInFolder(token.accessToken, folder.id);
    return NextResponse.json(
      {
        folderId: folder.id,
        folderName: folder.name,
        backups,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    if (err instanceof DriveFileAccessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[drive/backup GET] error:', err);
    return NextResponse.json({ error: '讀取 Google Drive 備份列表失敗' }, { status: 500 });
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
      folderId?: unknown;
      month?: unknown;
      data?: unknown;
      force?: unknown;
    }>(request);
    if (!parsedBody.ok) {
      return NextResponse.json(
        { error: parsedBody.error },
        { status: parsedBody.status },
      );
    }

    const payload = parsedBody.data;
    const folderId =
      typeof payload.folderId === 'string' ? payload.folderId.trim() : '';
    if (!isValidDriveId(folderId)) {
      return NextResponse.json({ error: '尚未選擇有效的備份資料夾' }, { status: 400 });
    }

    const month =
      typeof payload.month === 'string' && payload.month.trim()
        ? payload.month.trim()
        : getCurrentBackupMonth();
    if (!isValidBackupMonth(month) || !isBackupMonthWithinAllowedRange(month)) {
      return NextResponse.json({ error: '無效的備份月份範圍' }, { status: 400 });
    }

    if (!isValidDbPayload(payload.data)) {
      return NextResponse.json({ error: 'Invalid backup payload' }, { status: 400 });
    }

    const result = await runMonthlyAutoBackup(
      token.accessToken,
      folderId,
      payload.data,
      month,
      { force: Boolean(payload.force) },
    );
    return NextResponse.json(result, { headers: NO_STORE_HEADERS });
  } catch (err) {
    if (err instanceof DriveFileAccessError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[drive/backup POST] error:', err);
    return NextResponse.json({ error: '執行 Google Drive 備份失敗，請稍後再試' }, { status: 500 });
  }
}
