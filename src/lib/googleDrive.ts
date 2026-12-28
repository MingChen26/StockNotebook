import type { StockNotebookDB } from '@/types/stock';

const DEFAULT_DB_FILENAME = 'stock_notebook_db.json';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

export class DriveFileAccessError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'DriveFileAccessError';
    this.status = status;
  }
}

export function isValidStockNotebookDbShape(data: unknown): data is StockNotebookDB {
  return Boolean(
    data &&
      typeof data === 'object' &&
      !Array.isArray(data) &&
      Array.isArray((data as Partial<StockNotebookDB>).transactions),
  );
}

export function sanitizeDriveFileName(raw: string): string {
  const cleaned = raw
    .replace(/[\r\n\t/\\<>:"|?*\x00-\x1f]/g, '')
    .trim()
    .slice(0, 100);
  return cleaned || DEFAULT_DB_FILENAME;
}

/**
 * Extract a Google Drive File ID from a sharing URL or raw ID string.
 */
export function extractDriveFileId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';

  const pathMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (pathMatch) return pathMatch[1];

  const queryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (queryMatch) return queryMatch[1];

  return trimmed;
}

/**
 * Resolve the target Google Drive File ID from explicit request parameter or GOOGLE_DRIVE_FILE_ID env var.
 */
export function resolveTargetDriveFileId(
  requestedFileId?: string | null,
  envValue: string | undefined = process.env.GOOGLE_DRIVE_FILE_ID,
): string {
  const explicit = requestedFileId ? extractDriveFileId(requestedFileId) : '';
  if (explicit) return explicit;

  const fallback = extractDriveFileId(envValue ?? '');
  if (fallback) return fallback;

  throw new DriveFileAccessError(
    '尚未指定要同步的 Google Drive 檔案，請先選擇或建立檔案',
    400,
  );
}

async function fetchFileMetadata(
  accessToken: string,
  fileId: string,
): Promise<{ id: string; name: string }> {
  const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?fields=id,name&supportsAllDrives=true`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    await response.text().catch(() => '');
    if (response.status === 404 || response.status === 403) {
      throw new DriveFileAccessError(
        '無法存取該 Google Drive 檔案（在 drive.file 最小權限模式下，請使用「從 Google Drive 選擇檔案」重新授權該檔案，或由本 App 建立新檔案）',
        response.status,
      );
    }
    throw new Error(`Google Drive file lookup failed (${response.status})`);
  }

  return (await response.json()) as { id: string; name: string };
}

/**
 * Download and parse the user-authorized Google Drive JSON file.
 */
export async function readDbFromDrive(
  accessToken: string,
  requestedFileId?: string | null,
): Promise<{ fileId: string; fileName: string; data: StockNotebookDB | null }> {
  const targetId = resolveTargetDriveFileId(requestedFileId);
  const meta = await fetchFileMetadata(accessToken, targetId);

  const url = `${DRIVE_FILES_URL}/${encodeURIComponent(meta.id)}?alt=media&supportsAllDrives=true`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    await response.text().catch(() => '');
    throw new Error(`Google Drive read failed (${response.status})`);
  }

  const text = await response.text();
  if (!text.trim()) {
    return { fileId: meta.id, fileName: meta.name, data: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new DriveFileAccessError(
      '指定的 Google Drive 檔案內容不是有效的 JSON 格式',
      422,
    );
  }

  if (!isValidStockNotebookDbShape(parsed)) {
    throw new DriveFileAccessError(
      '所選檔案不是有效的股票筆記本資料檔，已取消同步以保護原檔案內容',
      422,
    );
  }

  return { fileId: meta.id, fileName: meta.name, data: parsed };
}

/**
 * Write StockNotebookDB JSON in-place to the specified Google Drive file.
 */
export async function writeDbToDrive(
  accessToken: string,
  db: StockNotebookDB,
  requestedFileId?: string | null,
): Promise<{ fileId: string; fileName: string; updatedAt: string }> {
  const targetId = resolveTargetDriveFileId(requestedFileId);
  const jsonBody = JSON.stringify(db, null, 2);

  const url = `${DRIVE_UPLOAD_URL}/${encodeURIComponent(
    targetId,
  )}?uploadType=media&fields=id,name&supportsAllDrives=true`;
  const response = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    body: jsonBody,
  });

  if (!response.ok) {
    await response.text().catch(() => '');
    if (response.status === 404 || response.status === 403) {
      throw new DriveFileAccessError(
        '無權寫入該 Google Drive 檔案，請透過選檔視窗重新授權或建立新檔案',
        response.status,
      );
    }
    throw new Error(`Google Drive write failed (${response.status})`);
  }

  const saved = (await response.json()) as { id: string; name?: string };
  return {
    fileId: saved.id,
    fileName: saved.name ?? DEFAULT_DB_FILENAME,
    updatedAt: db.updatedAt,
  };
}

/**
 * Create a new visible JSON database file in the user's Google Drive (authorized under drive.file).
 */
export async function createDbFileInDrive(
  accessToken: string,
  db: StockNotebookDB,
  fileName = DEFAULT_DB_FILENAME,
): Promise<{ fileId: string; fileName: string; updatedAt: string }> {
  const safeFileName = sanitizeDriveFileName(fileName);
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const boundary = `stock_notebook_boundary_${randomPart}`;
  const metadata = { name: safeFileName, mimeType: 'application/json' };
  const jsonBody = JSON.stringify(db, null, 2);
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonBody,
    `--${boundary}--`,
  ].join('\r\n');

  const response = await fetch(`${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!response.ok) {
    await response.text().catch(() => '');
    throw new Error(`Google Drive create failed (${response.status})`);
  }

  const saved = (await response.json()) as { id: string; name?: string };
  return {
    fileId: saved.id,
    fileName: saved.name ?? safeFileName,
    updatedAt: db.updatedAt,
  };
}
