export const MAX_AUTO_BACKUPS = 6;
export const BACKUP_FILE_PREFIX = 'stock_notebook_backup_';
export const AUTO_BACKUP_APP_PROPERTY_KEY = 'stockNotebookAutoBackup';
export const BACKUP_MONTH_APP_PROPERTY_KEY = 'backupMonth';

export interface AutoBackupConfig {
  folderId: string;
  folderName: string;
  lastBackupMonth: string | null;
  lastBackupAt: string | null;
}

export interface DriveBackupFile {
  id: string;
  name: string;
  backupMonth: string;
  createdTime?: string;
  modifiedTime?: string;
}

export function getCurrentBackupMonth(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function isValidBackupMonth(month: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
}

export function isBackupMonthWithinAllowedRange(
  month: string,
  now: Date = new Date(),
): boolean {
  if (!isValidBackupMonth(month)) {
    return false;
  }
  const [yearStr, monthStr] = month.split('-');
  const targetIndex = Number(yearStr) * 12 + (Number(monthStr) - 1);
  const currentUtcIndex = now.getUTCFullYear() * 12 + now.getUTCMonth();
  return Math.abs(targetIndex - currentUtcIndex) <= 1;
}

export function isValidDriveId(id: string): boolean {
  return id.length >= 1 && id.length <= 200 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function buildBackupFileName(month: string): string {
  return `${BACKUP_FILE_PREFIX}${month}.json`;
}

export function extractBackupMonthFromFile(file: {
  name?: string;
  appProperties?: Record<string, string>;
}): string {
  const propMonth = file.appProperties?.[BACKUP_MONTH_APP_PROPERTY_KEY];
  if (propMonth && isValidBackupMonth(propMonth)) {
    return propMonth;
  }

  const name = file.name ?? '';
  const match = new RegExp(`^${BACKUP_FILE_PREFIX}(\\d{4}-(?:0[1-9]|1[0-2]))\\.json$`).exec(
    name,
  );
  return match ? match[1] : '';
}

export function shouldRunMonthlyBackup(
  config: AutoBackupConfig | null,
  currentMonth: string,
  transactionCount: number,
): boolean {
  if (!config?.folderId?.trim()) {
    return false;
  }
  if (transactionCount <= 0) {
    return false;
  }
  if (!isValidBackupMonth(currentMonth)) {
    return false;
  }
  if (config.lastBackupMonth === currentMonth) {
    return false;
  }
  return true;
}

export function sortBackupFilesNewestFirst<T extends DriveBackupFile>(files: T[]): T[] {
  return [...files].sort((a, b) => {
    const monthCmp = b.backupMonth.localeCompare(a.backupMonth);
    if (monthCmp !== 0) {
      return monthCmp;
    }

    const timeA = a.modifiedTime || a.createdTime || '';
    const timeB = b.modifiedTime || b.createdTime || '';
    const timeCmp = timeB.localeCompare(timeA);
    if (timeCmp !== 0) {
      return timeCmp;
    }

    return b.name.localeCompare(a.name);
  });
}

export function selectBackupsToPrune<T extends DriveBackupFile>(
  files: T[],
  maxBackups = MAX_AUTO_BACKUPS,
): { kept: T[]; toDelete: T[] } {
  const sorted = sortBackupFilesNewestFirst(files);
  const seenMonths = new Set<string>();
  const uniqueByMonth: T[] = [];
  const duplicateDeletes: T[] = [];

  for (const file of sorted) {
    if (file.backupMonth) {
      if (seenMonths.has(file.backupMonth)) {
        duplicateDeletes.push(file);
        continue;
      }
      seenMonths.add(file.backupMonth);
    }
    uniqueByMonth.push(file);
  }

  const limit = Math.max(0, maxBackups);
  return {
    kept: uniqueByMonth.slice(0, limit),
    toDelete: [...uniqueByMonth.slice(limit), ...duplicateDeletes],
  };
}
