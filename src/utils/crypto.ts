/**
 * Web Crypto API utilities for End-to-End Encryption (AES-GCM 256-bit with PBKDF2)
 * Ensures private journal entries and sensitive health notes are encrypted client-side
 * before ever reaching local disk or cloud backup.
 */

// Helper to convert ArrayBuffer to Base64
export function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// Helper to convert Base64 to ArrayBuffer
export function base64ToBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

// Derive a 256-bit AES-GCM CryptoKey from a user passphrase and salt using PBKDF2
async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export interface EncryptedDataPayload {
  cipherText: string;
  iv: string;
  salt: string;
}

/**
 * Encrypt a text string with a user master passphrase
 */
export async function encryptText(text: string, passphrase: string): Promise<EncryptedDataPayload> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);

  const encoder = new TextEncoder();
  const encodedData = encoder.encode(text);

  const encryptedBuffer = await globalThis.crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
    },
    key,
    encodedData
  );

  return {
    cipherText: bufferToBase64(encryptedBuffer),
    iv: bufferToBase64(iv.buffer),
    salt: bufferToBase64(salt.buffer),
  };
}

/**
 * Decrypt a cipher text string using user master passphrase
 */
export async function decryptText(
  payload: EncryptedDataPayload,
  passphrase: string
): Promise<string> {
  const salt = new Uint8Array(base64ToBuffer(payload.salt));
  const iv = new Uint8Array(base64ToBuffer(payload.iv));
  const cipherBuffer = base64ToBuffer(payload.cipherText);

  const key = await deriveKey(passphrase, salt);

  try {
    const decryptedBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
      },
      key,
      cipherBuffer
    );

    const decoder = new TextDecoder();
    return decoder.decode(decryptedBuffer);
  } catch {
    throw new Error('Decryption failed: Incorrect passphrase or corrupted ciphertext.');
  }
}

/**
 * Quick SHA-256 hash for PIN / Passcode verification
 */
export async function hashPasscode(passcode: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(passcode + '_jivanos_salt_secure');
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
  return bufferToBase64(hashBuffer);
}

export const PIN_PBKDF2_ITERATIONS = 120_000;

export interface HashedPinPayload {
  pinHash: string;
  pinSalt: string;
  pinIterations: number;
}

/**
 * Constant-time string equality check using UTF-8 byte XOR accumulation
 * to avoid early-return timing leaks.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aBytes = encoder.encode(a);
  const bBytes = encoder.encode(b);
  const maxLen = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < maxLen; i++) {
    const ab = i < aBytes.length ? aBytes[i] : 0;
    const bb = i < bBytes.length ? bBytes[i] : 0;
    diff |= ab ^ bb;
  }
  return diff === 0;
}

/**
 * Derive a salted PBKDF2-SHA256 hash for an app-lock PIN (>= 100k iterations).
 * Generates a fresh 16-byte cryptographic random salt when saltBase64 is omitted.
 */
export async function hashPin(
  pin: string,
  saltBase64?: string,
  iterations: number = PIN_PBKDF2_ITERATIONS
): Promise<HashedPinPayload> {
  const safeIterations = Math.max(100_000, Math.floor(iterations) || PIN_PBKDF2_ITERATIONS);
  const salt = saltBase64
    ? new Uint8Array(base64ToBuffer(saltBase64))
    : globalThis.crypto.getRandomValues(new Uint8Array(16));

  const encoder = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(pin),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derivedBits = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: safeIterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return {
    pinHash: bufferToBase64(derivedBits),
    pinSalt: bufferToBase64(salt.buffer),
    pinIterations: safeIterations,
  };
}

/**
 * Verify a candidate PIN against a stored salted PBKDF2 hash in constant time.
 */
export async function verifyPinHash(
  pin: string,
  payload: HashedPinPayload
): Promise<boolean> {
  if (!pin || !payload?.pinHash || !payload?.pinSalt) {
    return false;
  }
  try {
    const derived = await hashPin(pin, payload.pinSalt, payload.pinIterations);
    return constantTimeEqual(derived.pinHash, payload.pinHash);
  } catch {
    return false;
  }
}

