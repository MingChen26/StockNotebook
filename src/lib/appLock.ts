export const APP_LOCK_STORAGE_KEY = 'stock_notebook_app_lock_v1';

let activeCeremonyCount = 0;
let suppressAutoLockUntil = 0;

export function suppressAppLockTemporarily(durationMs = 15000): void {
  suppressAutoLockUntil = Math.max(
    suppressAutoLockUntil,
    Date.now() + Math.max(0, durationMs),
  );
}

export function isAppLockAutoRelockSuppressed(): boolean {
  return activeCeremonyCount > 0 || Date.now() < suppressAutoLockUntil;
}

export function isIpHostname(hostname: string): boolean {
  const clean = hostname.trim();
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(clean) || clean.includes(':');
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export interface AppLockConfig {
  enabled: boolean;
  credentialId: string; // base64url
  publicKeySpki?: string; // base64url SPKI
  publicKeyAlg?: number; // -7 (ES256) or -257 (RS256)
  reLockDelayMs: number; // 0 (immediate), 60000, 300000
  enrolledAt: string;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  const binary = atob(padded);
  const buf = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Check WebAuthn authenticatorData flags: UP (0x01) and UV (0x04) must both be set.
 */
export function hasUserVerificationFlag(authData: Uint8Array): boolean {
  return authData.length >= 37 && (authData[32] & 0x05) === 0x05;
}

/**
 * Convert an ASN.1 DER-encoded ECDSA P-256 signature to 64-byte IEEE P1363 (r || s) format.
 */
export function derToP1363(der: Uint8Array): Uint8Array<ArrayBuffer> {
  const outBuf = new ArrayBuffer(64);
  const out = new Uint8Array(outBuf);

  if (der.length < 8 || der[0] !== 0x30) {
    throw new Error('Invalid DER signature');
  }

  let offset = 2;
  if (der[1] & 0x80) {
    const lenBytes = der[1] & 0x7f;
    offset = 2 + lenBytes;
  }

  if (der[offset] !== 0x02) {
    throw new Error('Invalid DER signature (expected INTEGER r)');
  }
  const rLen = der[offset + 1];
  const rStart = offset + 2;
  const rEnd = rStart + rLen;
  if (rEnd > der.length) {
    throw new Error('Invalid DER signature (r out of bounds)');
  }

  let rSlice = der.subarray(rStart, rEnd);
  while (rSlice.length > 32 && rSlice[0] === 0x00) {
    rSlice = rSlice.subarray(1);
  }
  if (rSlice.length > 32) {
    throw new Error('Invalid DER signature (r too long)');
  }
  out.set(rSlice, 32 - rSlice.length);

  const sTagOffset = rEnd;
  if (sTagOffset + 2 > der.length || der[sTagOffset] !== 0x02) {
    throw new Error('Invalid DER signature (expected INTEGER s)');
  }
  const sLen = der[sTagOffset + 1];
  const sStart = sTagOffset + 2;
  const sEnd = sStart + sLen;
  if (sEnd > der.length) {
    throw new Error('Invalid DER signature (s out of bounds)');
  }

  let sSlice = der.subarray(sStart, sEnd);
  while (sSlice.length > 32 && sSlice[0] === 0x00) {
    sSlice = sSlice.subarray(1);
  }
  if (sSlice.length > 32) {
    throw new Error('Invalid DER signature (s too long)');
  }
  out.set(sSlice, 64 - sSlice.length);

  return out;
}

export function isPwaStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const matchStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches === true;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return matchStandalone || iosStandalone;
}

export async function isBiometricLockSupported(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof window.PublicKeyCredential !== 'function') {
    return false;
  }
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
      return false;
    }
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function loadAppLockConfig(): AppLockConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(APP_LOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppLockConfig>;
    if (typeof parsed.credentialId !== 'string' || !parsed.credentialId) {
      return null;
    }
    return {
      enabled: Boolean(parsed.enabled),
      credentialId: parsed.credentialId,
      publicKeySpki:
        typeof parsed.publicKeySpki === 'string' ? parsed.publicKeySpki : undefined,
      publicKeyAlg:
        typeof parsed.publicKeyAlg === 'number' ? parsed.publicKeyAlg : undefined,
      reLockDelayMs:
        typeof parsed.reLockDelayMs === 'number' && parsed.reLockDelayMs >= 0
          ? parsed.reLockDelayMs
          : 0,
      enrolledAt:
        typeof parsed.enrolledAt === 'string' ? parsed.enrolledAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveAppLockConfig(cfg: AppLockConfig | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!cfg) {
      window.localStorage.removeItem(APP_LOCK_STORAGE_KEY);
    } else {
      window.localStorage.setItem(APP_LOCK_STORAGE_KEY, JSON.stringify(cfg));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function updateAppLockDelay(reLockDelayMs: number): void {
  const existing = loadAppLockConfig();
  if (!existing) return;
  saveAppLockConfig({
    ...existing,
    reLockDelayMs: Math.max(0, reLockDelayMs),
  });
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(length);
  const arr = new Uint8Array(buf);
  crypto.getRandomValues(arr);
  return arr;
}

/**
 * Enroll a WebAuthn platform authenticator (Face ID / Touch ID / Android Biometrics / Device PIN).
 */
export async function enrollBiometricLock(userLabel: string): Promise<AppLockConfig> {
  if (typeof window === 'undefined' || !navigator.credentials?.create) {
    throw new Error('此裝置或瀏覽器不支援生物辨識安全鎖');
  }
  if (!window.isSecureContext) {
    throw new Error('生物辨識安全鎖需要 HTTPS 安全連線（或 localhost）才能啟用');
  }
  if (isIpHostname(window.location.hostname)) {
    throw new Error('WebAuthn 不支援以純 IP 位址啟用，請改用正式 HTTPS 網域或 localhost');
  }

  const existing = loadAppLockConfig();
  const challenge = randomBytes(32);
  const userId = randomBytes(16);

  activeCeremonyCount += 1;
  try {
    const cred = (await navigator.credentials.create({
      publicKey: {
        rp: {
          name: '股票筆記本',
          id: window.location.hostname,
        },
        user: {
          id: userId,
          name: userLabel || 'Stock Notebook',
          displayName: userLabel || 'Stock Notebook',
        },
        challenge,
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!cred) {
      throw new Error('未完成生物辨識／手機密碼設定');
    }

    const response = cred.response as AuthenticatorAttestationResponse & {
      getPublicKey?: () => ArrayBuffer | null;
      getPublicKeyAlgorithm?: () => number;
    };

    let publicKeySpki: string | undefined;
    let publicKeyAlg: number | undefined;
    if (typeof response.getPublicKey === 'function') {
      const spki = response.getPublicKey();
      if (spki) {
        publicKeySpki = base64UrlEncode(new Uint8Array(spki));
        if (typeof response.getPublicKeyAlgorithm === 'function') {
          publicKeyAlg = response.getPublicKeyAlgorithm();
        }
      }
    }

    const cfg: AppLockConfig = {
      enabled: true,
      credentialId: base64UrlEncode(new Uint8Array(cred.rawId)),
      publicKeySpki,
      publicKeyAlg,
      reLockDelayMs: existing?.reLockDelayMs ?? 0,
      enrolledAt: new Date().toISOString(),
    };

    saveAppLockConfig(cfg);
    return cfg;
  } finally {
    activeCeremonyCount = Math.max(0, activeCeremonyCount - 1);
    suppressAppLockTemporarily(2000);
  }
}

/**
 * Verify the user with the enrolled platform authenticator and validate challenge, origin, rpIdHash, UV flag, and signature.
 */
export async function verifyBiometricLock(config: AppLockConfig): Promise<boolean> {
  if (typeof window === 'undefined' || !navigator.credentials?.get) {
    return false;
  }

  const challenge = randomBytes(32);
  const expectedChallengeB64 = base64UrlEncode(challenge);

  activeCeremonyCount += 1;
  try {
    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [
          {
            id: base64UrlDecode(config.credentialId),
            type: 'public-key',
            transports: ['internal'],
          },
        ],
        userVerification: 'required',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return false;
    }

    if (base64UrlEncode(new Uint8Array(assertion.rawId)) !== config.credentialId) {
      return false;
    }

    const response = assertion.response as AuthenticatorAssertionResponse;
    const clientDataText = new TextDecoder().decode(response.clientDataJSON);
    let clientData: { type?: string; challenge?: string; origin?: string };
    try {
      clientData = JSON.parse(clientDataText) as {
        type?: string;
        challenge?: string;
        origin?: string;
      };
    } catch {
      return false;
    }

    if (
      clientData.type !== 'webauthn.get' ||
      clientData.challenge !== expectedChallengeB64 ||
      clientData.origin !== window.location.origin
    ) {
      return false;
    }

    const authData = new Uint8Array(response.authenticatorData);
    if (!hasUserVerificationFlag(authData)) {
      return false;
    }

    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const rpIdHash = new Uint8Array(
        await crypto.subtle.digest(
          'SHA-256',
          new TextEncoder().encode(window.location.hostname),
        ),
      );
      if (!bytesEqual(authData.subarray(0, 32), rpIdHash)) {
        return false;
      }
    }

    if (
      config.publicKeySpki &&
      (config.publicKeyAlg === -7 || config.publicKeyAlg === -257) &&
      typeof crypto !== 'undefined' &&
      crypto.subtle
    ) {
      const spkiBytes = base64UrlDecode(config.publicKeySpki);
      const clientDataHash = await crypto.subtle.digest('SHA-256', response.clientDataJSON);

      const signedBuf = new ArrayBuffer(authData.length + clientDataHash.byteLength);
      const signedData = new Uint8Array(signedBuf);
      signedData.set(authData, 0);
      signedData.set(new Uint8Array(clientDataHash), authData.length);

      if (config.publicKeyAlg === -7) {
        const cryptoKey = await crypto.subtle.importKey(
          'spki',
          spkiBytes,
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify'],
        );
        const rawSig = derToP1363(new Uint8Array(response.signature));
        return crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          cryptoKey,
          rawSig,
          signedData,
        );
      }

      const cryptoKey = await crypto.subtle.importKey(
        'spki',
        spkiBytes,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      return crypto.subtle.verify(
        'RSASSA-PKCS1-v1_5',
        cryptoKey,
        response.signature,
        signedData,
      );
    }

    return true;
  } finally {
    activeCeremonyCount = Math.max(0, activeCeremonyCount - 1);
    suppressAppLockTemporarily(2000);
  }
}
