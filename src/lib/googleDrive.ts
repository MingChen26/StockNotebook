import type { StockNotebookDB } from '@/types/stock';

const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

export class DriveFileAccessError extends Error {
  status: number;

  constructor(message: string, status = 403) {
    super(message);
    this.name = 'DriveFileAccessError';
    this.status = status;
  }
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
 * Return the single Google Drive File ID permitted by server configuration.
 */
export function getAllowedDriveFileId(
  envValue: string | undefined = process.env.GOOGLE_DRIVE_FILE_ID,
): string {
  return extractDriveFileId(envValue ?? '');
}

/**
 * Enforce that only the configured GOOGLE_DRIVE_FILE_ID can be accessed.
 */
export function assertAllowedDriveFileId(
  requestedFileId?: string | null,
  envValue: string | undefined = process.env.GOOGLE_DRIVE_FILE_ID,
): string {
  const allowedId = getAllowedDriveFileId(envValue);
  if (!allowedId) {
    throw new DriveFileAccessError(
      '尚未設定 GOOGLE_DRIVE_FILE_ID，已停用 Google Drive 讀寫',
      403,
    );
  }

  if (requestedFileId && requestedFileId.trim()) {
    const requested = extractDriveFileId(requestedFileId);
    if (requested !== allowedId) {
      throw new DriveFileAccessError(
        '僅允許讀寫指定之 Google Drive 檔案，禁止存取其他檔案',
        403,
      );
    }
  }

  return allowedId;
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
    const detail = await response.text();
    throw new Error(`Google Drive file lookup failed (${response.status}): ${detail}`);
  }

  return (await response.json()) as { id: string; name: string };
}

/**
 * Download and parse only the configured GOOGLE_DRIVE_FILE_ID JSON file.
 */
export async function readDbFromDrive(
  accessToken: string,
  requestedFileId?: string | null,
): Promise<{ fileId: string; fileName: string; data: StockNotebookDB | null }> {
  const targetId = assertAllowedDriveFileId(requestedFileId);
  const meta = await fetchFileMetadata(accessToken, targetId);

  const url = `${DRIVE_FILES_URL}/${encodeURIComponent(meta.id)}?alt=media&supportsAllDrives=true`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Google Drive read failed (${response.status}): ${detail}`);
  }

  const text = await response.text();
  if (!text.trim()) {
    return { fileId: meta.id, fileName: meta.name, data: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('指定的 Google Drive 檔案內容不是有效的 JSON 格式');
  }

  return { fileId: meta.id, fileName: meta.name, data: parsed as StockNotebookDB };
}

/**
 * Write StockNotebookDB JSON strictly to the configured GOOGLE_DRIVE_FILE_ID.
 */
export async function writeDbToDrive(
  accessToken: string,
  db: StockNotebookDB,
  requestedFileId?: string | null,
): Promise<{ fileId: string; fileName: string; updatedAt: string }> {
  const targetId = assertAllowedDriveFileId(requestedFileId);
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
    const detail = await response.text();
    throw new Error(`Google Drive write failed (${response.status}): ${detail}`);
  }

  const saved = (await response.json()) as { id: string; name?: string };
  return {
    fileId: saved.id,
    fileName: saved.name ?? 'stock_notebook_db.json',
    updatedAt: db.updatedAt,
  };
}
