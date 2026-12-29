import { describe, expect, it } from 'vitest';
import {
  base64UrlDecode,
  base64UrlEncode,
  bytesEqual,
  derToP1363,
  hasUserVerificationFlag,
  isAppLockAutoRelockSuppressed,
  isIpHostname,
  suppressAppLockTemporarily,
} from './appLock';

describe('appLock helpers', () => {
  it('encodes and decodes base64url round-trip', () => {
    const src = new Uint8Array([0, 1, 2, 250, 251, 255, 42, 99]);
    const encoded = base64UrlEncode(src);
    const decoded = base64UrlDecode(encoded);
    expect(Array.from(decoded)).toEqual(Array.from(src));
  });

  it('validates UP (0x01) and UV (0x04) flags in authenticatorData', () => {
    const valid = new Uint8Array(37);
    valid[32] = 0x05;
    expect(hasUserVerificationFlag(valid)).toBe(true);

    const onlyUp = new Uint8Array(37);
    onlyUp[32] = 0x01;
    expect(hasUserVerificationFlag(onlyUp)).toBe(false);

    const tooShort = new Uint8Array(36);
    tooShort[32] = 0x05;
    expect(hasUserVerificationFlag(tooShort)).toBe(false);
  });

  it('converts ASN.1 DER ECDSA P-256 signatures (including 33-byte padded and 31-byte ints) to 64-byte P1363', () => {
    const rBytes = new Uint8Array(33);
    rBytes[0] = 0x00;
    rBytes[1] = 0x80;
    rBytes[32] = 0x11;

    const sBytes = new Uint8Array(31);
    sBytes[0] = 0x22;
    sBytes[30] = 0x33;

    const der = new Uint8Array(2 + 2 + rBytes.length + 2 + sBytes.length);
    let idx = 0;
    der[idx++] = 0x30;
    der[idx++] = 2 + rBytes.length + 2 + sBytes.length;
    der[idx++] = 0x02;
    der[idx++] = rBytes.length;
    der.set(rBytes, idx);
    idx += rBytes.length;
    der[idx++] = 0x02;
    der[idx++] = sBytes.length;
    der.set(sBytes, idx);

    const p1363 = derToP1363(der);
    expect(p1363.length).toBe(64);
    expect(p1363[0]).toBe(0x80);
    expect(p1363[31]).toBe(0x11);
    expect(p1363[32]).toBe(0x00);
    expect(p1363[33]).toBe(0x22);
    expect(p1363[63]).toBe(0x33);
  });

  it('detects IP hostnames, compares byte arrays, and temporarily suppresses auto-relock', () => {
    expect(isIpHostname('127.0.0.1')).toBe(true);
    expect(isIpHostname('::1')).toBe(true);
    expect(isIpHostname('localhost')).toBe(false);
    expect(isIpHostname('stock-notebook.vercel.app')).toBe(false);

    expect(bytesEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
    expect(bytesEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
    expect(bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false);

    expect(isAppLockAutoRelockSuppressed()).toBe(false);
    suppressAppLockTemporarily(5000);
    expect(isAppLockAutoRelockSuppressed()).toBe(true);
  });
});
