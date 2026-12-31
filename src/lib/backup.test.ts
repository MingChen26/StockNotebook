import { describe, expect, it } from 'vitest';
import {
  buildBackupFileName,
  extractBackupMonthFromFile,
  getCurrentBackupMonth,
  isBackupMonthWithinAllowedRange,
  isValidBackupMonth,
  isValidDriveId,
  MAX_AUTO_BACKUPS,
  selectBackupsToPrune,
  shouldRunMonthlyBackup,
  sortBackupFilesNewestFirst,
  type AutoBackupConfig,
  type DriveBackupFile,
} from './backup';

describe('backup helpers', () => {
  it('formats current backup month in local YYYY-MM', () => {
    expect(getCurrentBackupMonth(new Date(2026, 0, 5))).toBe('2026-01');
    expect(getCurrentBackupMonth(new Date(2026, 11, 31))).toBe('2026-12');
  });

  it('validates backup month format', () => {
    expect(isValidBackupMonth('2026-01')).toBe(true);
    expect(isValidBackupMonth('2026-12')).toBe(true);
    expect(isValidBackupMonth('2026-00')).toBe(false);
    expect(isValidBackupMonth('2026-13')).toBe(false);
    expect(isValidBackupMonth('2026-1')).toBe(false);
    expect(isValidBackupMonth('2026/01')).toBe(false);
  });

  it('validates Google Drive IDs strictly', () => {
    expect(isValidDriveId('1AbC_dEf-12345')).toBe(true);
    expect(isValidDriveId('')).toBe(false);
    expect(isValidDriveId("folder' or '1'='1")).toBe(false);
    expect(isValidDriveId('folder with space')).toBe(false);
    expect(isValidDriveId('a'.repeat(201))).toBe(false);
  });

  it('builds and extracts backup file names and months', () => {
    expect(buildBackupFileName('2026-12')).toBe('stock_notebook_backup_2026-12.json');
    expect(
      extractBackupMonthFromFile({
        name: 'stock_notebook_backup_2026-11.json',
        appProperties: { backupMonth: '2026-12' },
      }),
    ).toBe('2026-12');
    expect(
      extractBackupMonthFromFile({
        name: 'stock_notebook_backup_2026-11.json',
      }),
    ).toBe('2026-11');
    expect(
      extractBackupMonthFromFile({
        name: 'unrelated.json',
        appProperties: { backupMonth: 'invalid' },
      }),
    ).toBe('');
  });

  it('evaluates shouldRunMonthlyBackup rules accurately', () => {
    const baseConfig: AutoBackupConfig = {
      folderId: 'folder_123',
      folderName: 'Backups',
      lastBackupMonth: null,
      lastBackupAt: null,
    };

    expect(shouldRunMonthlyBackup(null, '2026-12', 5)).toBe(false);
    expect(
      shouldRunMonthlyBackup({ ...baseConfig, folderId: '   ' }, '2026-12', 5),
    ).toBe(false);
    expect(shouldRunMonthlyBackup(baseConfig, '2026-12', 0)).toBe(false);
    expect(shouldRunMonthlyBackup(baseConfig, 'invalid', 5)).toBe(false);
    expect(
      shouldRunMonthlyBackup({ ...baseConfig, lastBackupMonth: '2026-12' }, '2026-12', 5),
    ).toBe(false);
    expect(
      shouldRunMonthlyBackup({ ...baseConfig, lastBackupMonth: '2026-11' }, '2026-12', 5),
    ).toBe(true);
    expect(shouldRunMonthlyBackup(baseConfig, '2026-12', 1)).toBe(true);
  });

  it('sorts backups newest first and prunes beyond max limit', () => {
    const files: DriveBackupFile[] = [
      { id: '1', name: 'stock_notebook_backup_2026-06.json', backupMonth: '2026-06' },
      { id: '2', name: 'stock_notebook_backup_2026-12.json', backupMonth: '2026-12' },
      { id: '3', name: 'stock_notebook_backup_2026-08.json', backupMonth: '2026-08' },
      { id: '4', name: 'stock_notebook_backup_2026-10.json', backupMonth: '2026-10' },
      { id: '5', name: 'stock_notebook_backup_2026-07.json', backupMonth: '2026-07' },
      { id: '6', name: 'stock_notebook_backup_2026-11.json', backupMonth: '2026-11' },
      { id: '7', name: 'stock_notebook_backup_2026-09.json', backupMonth: '2026-09' },
      { id: '8', name: 'stock_notebook_backup_2026-05.json', backupMonth: '2026-05' },
    ];

    const sorted = sortBackupFilesNewestFirst(files);
    expect(sorted.map((f) => f.backupMonth)).toEqual([
      '2026-12',
      '2026-11',
      '2026-10',
      '2026-09',
      '2026-08',
      '2026-07',
      '2026-06',
      '2026-05',
    ]);

    const { kept, toDelete } = selectBackupsToPrune(files, MAX_AUTO_BACKUPS);
    expect(kept).toHaveLength(6);
    expect(kept.map((f) => f.backupMonth)).toEqual([
      '2026-12',
      '2026-11',
      '2026-10',
      '2026-09',
      '2026-08',
      '2026-07',
    ]);
    expect(toDelete.map((f) => f.backupMonth)).toEqual(['2026-06', '2026-05']);

    const noPrune = selectBackupsToPrune(files.slice(0, 6), MAX_AUTO_BACKUPS);
    expect(noPrune.kept).toHaveLength(6);
    expect(noPrune.toDelete).toHaveLength(0);
  });

  it('validates backup month within +/- 1 month of current UTC month', () => {
    const decNow = new Date(Date.UTC(2026, 11, 31, 10, 0, 0));
    expect(isBackupMonthWithinAllowedRange('2026-12', decNow)).toBe(true);
    expect(isBackupMonthWithinAllowedRange('2026-11', decNow)).toBe(true);
    expect(isBackupMonthWithinAllowedRange('2027-01', decNow)).toBe(true);
    expect(isBackupMonthWithinAllowedRange('2026-10', decNow)).toBe(false);
    expect(isBackupMonthWithinAllowedRange('2027-02', decNow)).toBe(false);
    expect(isBackupMonthWithinAllowedRange('9999-12', decNow)).toBe(false);
    expect(isBackupMonthWithinAllowedRange('invalid', decNow)).toBe(false);

    const janNow = new Date(Date.UTC(2027, 0, 1, 2, 0, 0));
    expect(isBackupMonthWithinAllowedRange('2026-12', janNow)).toBe(true);
    expect(isBackupMonthWithinAllowedRange('2027-01', janNow)).toBe(true);
    expect(isBackupMonthWithinAllowedRange('2027-02', janNow)).toBe(true);
    expect(isBackupMonthWithinAllowedRange('2026-11', janNow)).toBe(false);
  });

  it('deduplicates same-month backups before pruning to max limit', () => {
    const files: DriveBackupFile[] = [
      {
        id: '12-new',
        name: 'stock_notebook_backup_2026-12.json',
        backupMonth: '2026-12',
        modifiedTime: '2026-12-31T10:00:00Z',
      },
      {
        id: '12-old',
        name: 'stock_notebook_backup_2026-12.json',
        backupMonth: '2026-12',
        modifiedTime: '2026-12-01T10:00:00Z',
      },
      { id: '11', name: 'stock_notebook_backup_2026-11.json', backupMonth: '2026-11' },
      { id: '10', name: 'stock_notebook_backup_2026-10.json', backupMonth: '2026-10' },
      { id: '09', name: 'stock_notebook_backup_2026-09.json', backupMonth: '2026-09' },
      { id: '08', name: 'stock_notebook_backup_2026-08.json', backupMonth: '2026-08' },
      { id: '07', name: 'stock_notebook_backup_2026-07.json', backupMonth: '2026-07' },
      { id: '06', name: 'stock_notebook_backup_2026-06.json', backupMonth: '2026-06' },
    ];

    const { kept, toDelete } = selectBackupsToPrune(files, MAX_AUTO_BACKUPS);
    expect(kept.map((f) => f.id)).toEqual(['12-new', '11', '10', '09', '08', '07']);
    expect(toDelete.map((f) => f.id)).toEqual(['06', '12-old']);
  });
});
