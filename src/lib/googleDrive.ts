import type { StockNotebookDB } from '@/types/stock';
import {
  AUTO_BACKUP_APP_PROPERTY_KEY,
  BACKUP_MONTH_APP_PROPERTY_KEY,
  buildBackupFileName,
  extractBackupMonthFromFile,
  isValidBackupMonth,
  isValidDriveId,
  MAX_AUTO_BACKUPS,
  selectBackupsToPrune,
  sortBackupFilesNewestFirst,
  type DriveBackupFile,
} from './backup';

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

export interface MonthlyBackupResult {
  skipped: boolean;
  updated: boolean;
  folderId: string;
  folderName: string;
  month: string;
  fileId: string;
  fileName: string;
  backupAt: string;
  backups: DriveBackupFile[];
  prunedCount: number;
}

/**
 * Verify that the given Google Drive folder exists, is not trashed, and is accessible.
 */
export async function verifyDriveFolderAccess(
  accessToken: string,
  folderId: string,
): Promise<{ id: string; name: string }> {
  const trimmed = folderId.trim();
  if (!isValidDriveId(trimmed)) {
    throw new DriveFileAccessError('無效的 Google Drive 資料夾 ID', 400);
  }

  const url = `${DRIVE_FILES_URL}/${encodeURIComponent(
    trimmed,
  )}?fields=id,name,mimeType,trashed&supportsAllDrives=true`;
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
        '無法存取該 Google Drive 備份資料夾，請重新選擇資料夾以授權',
        response.status,
      );
    }
    throw new Error(`Google Drive folder lookup failed (${response.status})`);
  }

  const meta = (await response.json()) as {
    id: string;
    name?: string;
    mimeType?: string;
    trashed?: boolean;
  };

  if (meta.trashed) {
    throw new DriveFileAccessError('所選的 Google Drive 備份資料夾已被移至垃圾桶', 404);
  }

  if (meta.mimeType !== 'application/vnd.google-apps.folder') {
    throw new DriveFileAccessError('所選的 Google Drive 項目不是資料夾', 400);
  }

  return {
    id: meta.id,
    name: meta.name || 'Google Drive 資料夾',
  };
}

/**
 * List automatic backup JSON files created by this app inside the specified folder.
 */
export async function listAutoBackupsInFolder(
  accessToken: string,
  folderId: string,
): Promise<DriveBackupFile[]> {
  const trimmed = folderId.trim();
  if (!isValidDriveId(trimmed)) {
    throw new DriveFileAccessError('無效的 Google Drive 資料夾 ID', 400);
  }

  const query = `'${trimmed}' in parents and trashed = false and appProperties has { key='${AUTO_BACKUP_APP_PROPERTY_KEY}' and value='true' }`;
  const params = new URLSearchParams({
    q: query,
    fields: 'files(id,name,createdTime,modifiedTime,appProperties)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    pageSize: '100',
  });

  const response = await fetch(`${DRIVE_FILES_URL}?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    await response.text().catch(() => '');
    if (response.status === 404 || response.status === 403) {
      throw new DriveFileAccessError(
        '無法讀取該 Google Drive 備份資料夾內容，請重新選擇資料夾',
        response.status,
      );
    }
    throw new Error(`Google Drive backup list failed (${response.status})`);
  }

  const json = (await response.json()) as {
    files?: Array<{
      id: string;
      name?: string;
      createdTime?: string;
      modifiedTime?: string;
      appProperties?: Record<string, string>;
    }>;
  };

  const mapped: DriveBackupFile[] = (json.files ?? []).map((file) => ({
    id: file.id,
    name: file.name || 'stock_notebook_backup.json',
    backupMonth: extractBackupMonthFromFile(file),
    createdTime: file.createdTime,
    modifiedTime: file.modifiedTime,
  }));

  return sortBackupFilesNewestFirst(mapped);
}

async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  const response = await fetch(
    `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );
  if (!response.ok && response.status !== 404) {
    await response.text().catch(() => '');
    throw new Error(`Google Drive delete failed (${response.status})`);
  }
}

async function pruneOldBackups(
  accessToken: string,
  files: DriveBackupFile[],
  maxBackups: number,
): Promise<{ kept: DriveBackupFile[]; prunedCount: number }> {
  const { kept, toDelete } = selectBackupsToPrune(files, maxBackups);
  let prunedCount = 0;
  for (const file of toDelete) {
    try {
      await deleteDriveFile(accessToken, file.id);
      prunedCount += 1;
    } catch (err) {
      console.warn(`[googleDrive] Failed to prune old backup ${file.id}:`, err);
    }
  }
  return { kept, prunedCount };
}

/**
 * Create or update the monthly backup file in the chosen folder and retain at most maxBackups files.
 */
export async function runMonthlyAutoBackup(
  accessToken: string,
  folderId: string,
  db: StockNotebookDB,
  month: string,
  options?: { force?: boolean; maxBackups?: number },
): Promise<MonthlyBackupResult> {
  if (!isValidDriveId(folderId.trim())) {
    throw new DriveFileAccessError('無效的 Google Drive 資料夾 ID', 400);
  }
  if (!isValidBackupMonth(month)) {
    throw new DriveFileAccessError('無效的備份月份格式', 400);
  }

  const maxBackups = options?.maxBackups ?? MAX_AUTO_BACKUPS;
  const folder = await verifyDriveFolderAccess(accessToken, folderId);
  const existingFiles = await listAutoBackupsInFolder(accessToken, folder.id);
  const targetFileName = buildBackupFileName(month);
  const existing = existingFiles.find(
    (file) => file.backupMonth === month || file.name === targetFileName,
  );

  if (existing && !options?.force) {
    const { kept, prunedCount } = await pruneOldBackups(
      accessToken,
      existingFiles,
      maxBackups,
    );
    return {
      skipped: true,
      updated: false,
      folderId: folder.id,
      folderName: folder.name,
      month,
      fileId: existing.id,
      fileName: existing.name,
      backupAt: existing.modifiedTime ?? existing.createdTime ?? new Date().toISOString(),
      backups: kept,
      prunedCount,
    };
  }

  const jsonBody = JSON.stringify(db, null, 2);
  let savedFile: DriveBackupFile;

  if (existing && options?.force) {
    const response = await fetch(
      `${DRIVE_UPLOAD_URL}/${encodeURIComponent(
        existing.id,
      )}?uploadType=media&fields=id,name,createdTime,modifiedTime,appProperties&supportsAllDrives=true`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: jsonBody,
      },
    );

    if (!response.ok) {
      await response.text().catch(() => '');
      if (response.status === 404 || response.status === 403) {
        throw new DriveFileAccessError(
          '無法覆寫該 Google Drive 備份檔案，請重新選擇備份資料夾',
          response.status,
        );
      }
      throw new Error(`Google Drive backup update failed (${response.status})`);
    }

    const updated = (await response.json()) as {
      id: string;
      name?: string;
      createdTime?: string;
      modifiedTime?: string;
      appProperties?: Record<string, string>;
    };
    savedFile = {
      id: updated.id,
      name: updated.name ?? existing.name,
      backupMonth: extractBackupMonthFromFile(updated) || month,
      createdTime: updated.createdTime,
      modifiedTime: updated.modifiedTime,
    };
  } else {
    const randomPart =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const boundary = `stock_notebook_backup_boundary_${randomPart}`;
    const metadata = {
      name: targetFileName,
      mimeType: 'application/json',
      parents: [folder.id],
      appProperties: {
        [AUTO_BACKUP_APP_PROPERTY_KEY]: 'true',
        [BACKUP_MONTH_APP_PROPERTY_KEY]: month,
      },
    };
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

    const response = await fetch(
      `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=id,name,createdTime,modifiedTime,appProperties&supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body,
      },
    );

    if (!response.ok) {
      await response.text().catch(() => '');
      if (response.status === 404 || response.status === 403) {
        throw new DriveFileAccessError(
          '無法寫入該 Google Drive 備份資料夾，請重新選擇資料夾以授權',
          response.status,
        );
      }
      throw new Error(`Google Drive backup create failed (${response.status})`);
    }

    const created = (await response.json()) as {
      id: string;
      name?: string;
      createdTime?: string;
      modifiedTime?: string;
      appProperties?: Record<string, string>;
    };
    savedFile = {
      id: created.id,
      name: created.name ?? targetFileName,
      backupMonth: extractBackupMonthFromFile(created) || month,
      createdTime: created.createdTime,
      modifiedTime: created.modifiedTime,
    };
  }

  const nextFiles = [
    savedFile,
    ...existingFiles.filter((file) => file.id !== savedFile.id),
  ];
  const { kept, prunedCount } = await pruneOldBackups(accessToken, nextFiles, maxBackups);

  return {
    skipped: false,
    updated: Boolean(existing && options?.force),
    folderId: folder.id,
    folderName: folder.name,
    month,
    fileId: savedFile.id,
    fileName: savedFile.name,
    backupAt: savedFile.modifiedTime ?? savedFile.createdTime ?? new Date().toISOString(),
    backups: kept,
    prunedCount,
  };
}
