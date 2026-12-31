export interface PickedDriveFile {
  fileId: string;
  fileName: string;
}

export interface PickedDriveFolder {
  folderId: string;
  folderName: string;
}

interface PickerConfigResponse {
  accessToken: string;
  apiKey: string;
  appId: string;
}

interface GooglePickerDocument {
  id?: string;
  name?: string;
}

interface GooglePickerCallbackData {
  action?: string;
  docs?: GooglePickerDocument[];
}

interface GapiGlobal {
  load: (api: string, options: { callback: () => void; onerror?: () => void }) => void;
}

interface GooglePickerNamespace {
  Action: { PICKED: string; CANCEL: string };
  ViewId: { DOCS: string; FOLDERS: string };
  DocsView: new (viewId?: string) => {
    setIncludeFolders: (include: boolean) => unknown;
    setSelectFolderEnabled: (enabled: boolean) => unknown;
    setMimeTypes: (mimeTypes: string) => unknown;
  };
  PickerBuilder: new () => {
    setAppId: (appId: string) => GooglePickerBuilderInstance;
  };
}

interface GooglePickerBuilderInstance {
  setAppId: (appId: string) => GooglePickerBuilderInstance;
  setOAuthToken: (token: string) => GooglePickerBuilderInstance;
  setDeveloperKey: (key: string) => GooglePickerBuilderInstance;
  setTitle: (title: string) => GooglePickerBuilderInstance;
  addView: (view: unknown) => GooglePickerBuilderInstance;
  setCallback: (cb: (data: GooglePickerCallbackData) => void) => GooglePickerBuilderInstance;
  build: () => { setVisible: (visible: boolean) => void };
}

function getWindow(): Window & {
  gapi?: GapiGlobal;
  google?: { picker?: GooglePickerNamespace };
} {
  return window as unknown as Window & {
    gapi?: GapiGlobal;
    google?: { picker?: GooglePickerNamespace };
  };
}

let gapiScriptPromise: Promise<void> | null = null;

function loadGooglePickerSdk(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Picker 僅能於瀏覽器開啟'));
  }

  const win = getWindow();
  if (win.google?.picker) {
    return Promise.resolve();
  }

  if (!gapiScriptPromise) {
    gapiScriptPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src="https://apis.google.com/js/api.js"]',
      );
      const onLoaded = () => {
        const gapi = getWindow().gapi;
        if (!gapi) {
          reject(new Error('無法載入 Google API SDK'));
          return;
        }
        gapi.load('picker', {
          callback: () => resolve(),
          onerror: () => reject(new Error('無法載入 Google Picker 模組')),
        });
      };

      if (existing) {
        if (getWindow().gapi) {
          onLoaded();
        } else {
          existing.addEventListener('load', onLoaded, { once: true });
          existing.addEventListener(
            'error',
            () => reject(new Error('無法載入 Google API 腳本')),
            { once: true },
          );
        }
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://apis.google.com/js/api.js';
      script.async = true;
      script.defer = true;
      script.onload = onLoaded;
      script.onerror = () => reject(new Error('無法載入 Google API 腳本'));
      document.head.appendChild(script);
    });
  }

  return gapiScriptPromise.catch((err) => {
    gapiScriptPromise = null;
    throw err;
  });
}

/**
 * Open Google Drive Picker so the user can explicitly authorize a single file under drive.file scope.
 */
export async function openGoogleDrivePicker(): Promise<PickedDriveFile | null> {
  const res = await fetch('/api/drive/picker-config', { cache: 'no-store' });
  const cfg = (await res.json()) as Partial<PickerConfigResponse> & { error?: string };
  if (!res.ok || !cfg.accessToken || !cfg.apiKey || !cfg.appId) {
    throw new Error(cfg.error || '無法取得 Google Picker 設定');
  }

  await loadGooglePickerSdk();
  const pickerNs = getWindow().google?.picker;
  if (!pickerNs) {
    throw new Error('Google Picker 初始化失敗');
  }

  return new Promise<PickedDriveFile | null>((resolve) => {
    const view = new pickerNs.DocsView(pickerNs.ViewId.DOCS);
    view.setIncludeFolders(true);
    view.setSelectFolderEnabled(false);

    const picker = new pickerNs.PickerBuilder()
      .setAppId(cfg.appId as string)
      .setOAuthToken(cfg.accessToken as string)
      .setDeveloperKey(cfg.apiKey as string)
      .addView(view)
      .setCallback((data: GooglePickerCallbackData) => {
        if (data.action === pickerNs.Action.PICKED) {
          const doc = data.docs?.[0];
          if (doc?.id) {
            resolve({
              fileId: doc.id,
              fileName: doc.name || 'stock_notebook_db.json',
            });
            return;
          }
        }
        if (data.action === pickerNs.Action.CANCEL) {
          resolve(null);
        }
      })
      .build();

    picker.setVisible(true);
  });
}

/**
 * Open Google Drive Picker so the user can select a destination folder for automatic backups.
 */
export async function openGoogleDriveFolderPicker(): Promise<PickedDriveFolder | null> {
  const res = await fetch('/api/drive/picker-config', { cache: 'no-store' });
  const cfg = (await res.json()) as Partial<PickerConfigResponse> & { error?: string };
  if (!res.ok || !cfg.accessToken || !cfg.apiKey || !cfg.appId) {
    throw new Error(cfg.error || '無法取得 Google Picker 設定');
  }

  await loadGooglePickerSdk();
  const pickerNs = getWindow().google?.picker;
  if (!pickerNs) {
    throw new Error('Google Picker 初始化失敗');
  }

  return new Promise<PickedDriveFolder | null>((resolve) => {
    const view = new pickerNs.DocsView(pickerNs.ViewId.FOLDERS);
    view.setIncludeFolders(true);
    view.setSelectFolderEnabled(true);
    view.setMimeTypes('application/vnd.google-apps.folder');

    const picker = new pickerNs.PickerBuilder()
      .setAppId(cfg.appId as string)
      .setOAuthToken(cfg.accessToken as string)
      .setDeveloperKey(cfg.apiKey as string)
      .setTitle('選擇 Google Drive 備份資料夾')
      .addView(view)
      .setCallback((data: GooglePickerCallbackData) => {
        if (data.action === pickerNs.Action.PICKED) {
          const doc = data.docs?.[0];
          if (doc?.id) {
            resolve({
              folderId: doc.id,
              folderName: doc.name || 'Google Drive 資料夾',
            });
            return;
          }
        }
        if (data.action === pickerNs.Action.CANCEL) {
          resolve(null);
        }
      })
      .build();

    picker.setVisible(true);
  });
}
