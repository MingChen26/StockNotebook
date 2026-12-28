import type { StockNotebookDB } from '@/types/stock';

const DEFAULT_DB_FILENAME = 'stock_notebook_db.json';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

interface DriveFileListResponse {
  files?: Array<{ id: string; name: string; modifiedTime?: string }>;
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
 * Search for the default database JSON file in the user's Google Drive.
 */
export async function findVisibleDbFile(
  accessToken: string,
): Promise<{ id: string; name: string } | null> {
  const query = encodeURIComponent(`name='${DEFAULT_DB_FILENAME}' and trashed=false`);
  const url = `${DRIVE_FILES_URL}?spaces=drive&q=${query}&fields=files(id,name,modifiedTime)&pageSize=1`;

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
  const first = json.files?.[0];
  return first ? { id: first.id, name: first.name } : null;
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
 * Download and parse a specific Google Drive JSON file (or fallback to stock_notebook_db.json).
 */
export async function readDbFromDrive(
  accessToken: string,
  specifiedFileId?: string | null,
): Promise<{ fileId: string | null; fileName: string | null; data: StockNotebookDB | null }> {
  let targetId = specifiedFileId ? extractDriveFileId(specifiedFileId) : '';
  if (!targetId && process.env.GOOGLE_DRIVE_FILE_ID) {
    targetId = extractDriveFileId(process.env.GOOGLE_DRIVE_FILE_ID);
  }

  let fileName: string | null = null;
  if (targetId) {
    const meta = await fetchFileMetadata(accessToken, targetId);
    targetId = meta.id;
    fileName = meta.name;
  } else {
    const found = await findVisibleDbFile(accessToken);
    if (!found) {
      return { fileId: null, fileName: null, data: null };
    }
    targetId = found.id;
    fileName = found.name;
  }

  const url = `${DRIVE_FILES_URL}/${encodeURIComponent(targetId)}?alt=media&supportsAllDrives=true`;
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
    return { fileId: targetId, fileName, data: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('指定的 Google Drive 檔案內容不是有效的 JSON 格式');
  }

  return { fileId: targetId, fileName, data: parsed as StockNotebookDB };
}

/**
 * Write StockNotebookDB JSON to a specific Google Drive file (preserving its name/folder),
 * or create stock_notebook_db.json in Drive root if no fileId is specified.
 */
export async function writeDbToDrive(
  accessToken: string,
  db: StockNotebookDB,
  existingFileId?: string | null,
): Promise<{ fileId: string; fileName: string; updatedAt: string }> {
  let targetId = existingFileId ? extractDriveFileId(existingFileId) : '';
  if (!targetId && process.env.GOOGLE_DRIVE_FILE_ID) {
    targetId = extractDriveFileId(process.env.GOOGLE_DRIVE_FILE_ID);
  }
  if (!targetId) {
    const found = await findVisibleDbFile(accessToken);
    targetId = found?.id ?? '';
  }

  const jsonBody = JSON.stringify(db, null, 2);

  if (targetId) {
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
      fileName: saved.name ?? DEFAULT_DB_FILENAME,
      updatedAt: db.updatedAt,
    };
  }

  const boundary = `stock_notebook_boundary_${Date.now()}`;
  const metadata = { name: DEFAULT_DB_FILENAME, mimeType: 'application/json' };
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
    const detail = await response.text();
    throw new Error(`Google Drive create failed (${response.status}): ${detail}`);
  }

  const saved = (await response.json()) as { id: string; name?: string };
  return {
    fileId: saved.id,
    fileName: saved.name ?? DEFAULT_DB_FILENAME,
    updatedAt: db.updatedAt,
  };
}
