import type { StockNotebookDB } from '@/types/stock';

const DB_FILENAME = 'stock_notebook_db.json';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

interface DriveFileListResponse {
  files?: Array<{ id: string; name: string; modifiedTime?: string }>;
}

/**
 * Find the database JSON file inside the user's hidden appDataFolder.
 */
export async function findDbFile(accessToken: string): Promise<string | null> {
  const query = encodeURIComponent(`name='${DB_FILENAME}' and trashed=false`);
  const url = `${DRIVE_FILES_URL}?spaces=appDataFolder&q=${query}&fields=files(id,name,modifiedTime)&pageSize=1`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Google Drive search failed (${response.status}): ${detail}`);
  }

  const json = (await response.json()) as DriveFileListResponse;
  return json.files?.[0]?.id ?? null;
}

/**
 * Download and parse stock_notebook_db.json from Google Drive appDataFolder.
 */
export async function readDbFromDrive(
  accessToken: string,
): Promise<{ fileId: string | null; data: StockNotebookDB | null }> {
  const fileId = await findDbFile(accessToken);
  if (!fileId) {
    return { fileId: null, data: null };
  }

  const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`;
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

  const data = (await response.json()) as StockNotebookDB;
  return { fileId, data };
}

/**
 * Create or update stock_notebook_db.json in Google Drive appDataFolder via multipart upload.
 */
export async function writeDbToDrive(
  accessToken: string,
  db: StockNotebookDB,
  existingFileId?: string | null,
): Promise<{ fileId: string; updatedAt: string }> {
  const fileId = existingFileId ?? (await findDbFile(accessToken));
  const boundary = `stock_notebook_boundary_${Date.now()}`;

  const metadata = fileId
    ? { name: DB_FILENAME, mimeType: 'application/json' }
    : { name: DB_FILENAME, parents: ['appDataFolder'], mimeType: 'application/json' };

  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(db),
    `--${boundary}--`,
  ].join('\r\n');

  const url = fileId
    ? `${DRIVE_UPLOAD_URL}/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id`
    : `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id`;

  const response = await fetch(url, {
    method: fileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Google Drive write failed (${response.status}): ${detail}`);
  }

  const saved = (await response.json()) as { id: string };
  return {
    fileId: saved.id,
    updatedAt: db.updatedAt,
  };
}
