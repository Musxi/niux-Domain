/**
 * Server-side secret encryption using Web Crypto HKDF-SHA256 + AES-GCM-256.
 * Strictly isolated to env.ENCRYPTION_MASTER_KEY — never falls back to SESSION_SECRET.
 */

const ENC_PREFIX = 'enc:v1:';
const HKDF_SALT = new TextEncoder().encode('niux-d1-secrets-hkdf-salt-v1');
const HKDF_INFO = new TextEncoder().encode('niux-d1-secrets-aes-256-gcm-v1');
const PREVIEW_FALLBACK_MASTER_KEY = 'niux-preview-local-encryption-master-key-v1-dev-only';

function isPreviewMode(env: CloudflareEnv): boolean {
  return env?.ALLOW_DEV_MOCK_AUTH === 'true';
}

export function hasEncryptionMasterKey(env: CloudflareEnv): boolean {
  return typeof env?.ENCRYPTION_MASTER_KEY === 'string' && env.ENCRYPTION_MASTER_KEY.trim().length > 0;
}

function resolveMasterKey(env: CloudflareEnv, purpose: 'encrypt' | 'decrypt'): string {
  if (hasEncryptionMasterKey(env)) {
    return env.ENCRYPTION_MASTER_KEY!.trim();
  }
  if (isPreviewMode(env)) {
    return PREVIEW_FALLBACK_MASTER_KEY;
  }
  if (purpose === 'encrypt') {
    throw new Error('ENCRYPTION_MASTER_KEY is required to persist secrets in D1');
  }
  throw new Error('ENCRYPTION_MASTER_KEY is required to decrypt stored secrets');
}

async function deriveAesGcmKey(masterKey: string, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const rawKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(masterKey),
    'HKDF',
    false,
    ['deriveKey']
  );

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: HKDF_SALT,
      info: HKDF_INFO,
    },
    rawKey,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export async function encryptSecret(plaintext: string, env: CloudflareEnv): Promise<string> {
  if (!plaintext) return '';
  if (plaintext.startsWith(ENC_PREFIX)) return plaintext;

  const masterKey = resolveMasterKey(env, 'encrypt');
  const key = await deriveAesGcmKey(masterKey, 'encrypt');
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);

  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plaintext)
  );

  return `${ENC_PREFIX}${bytesToBase64Url(iv)}:${bytesToBase64Url(new Uint8Array(cipherBuf))}`;
}

export async function decryptSecret(stored: string, env: CloudflareEnv): Promise<string> {
  if (!stored) return '';
  if (!stored.startsWith(ENC_PREFIX)) {
    // Legacy plaintext fallback for secrets saved prior to enc:v1 encryption
    return stored;
  }

  const body = stored.slice(ENC_PREFIX.length);
  const sepIdx = body.indexOf(':');
  if (sepIdx <= 0 || sepIdx === body.length - 1) {
    throw new Error('Malformed encrypted secret payload');
  }

  const ivB64 = body.slice(0, sepIdx);
  const cipherB64 = body.slice(sepIdx + 1);
  const iv = base64UrlToBytes(ivB64);
  const cipherBytes = base64UrlToBytes(cipherB64);
  if (iv.length !== 12 || cipherBytes.length === 0) {
    throw new Error('Invalid encrypted secret parameters');
  }

  const masterKey = resolveMasterKey(env, 'decrypt');
  const key = await deriveAesGcmKey(masterKey, 'decrypt');
  const plainBuf = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer,
    },
    key,
    cipherBytes.buffer.slice(cipherBytes.byteOffset, cipherBytes.byteOffset + cipherBytes.byteLength) as ArrayBuffer
  );

  return new TextDecoder().decode(plainBuf);
}
