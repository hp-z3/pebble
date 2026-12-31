/**
 * Pure Web Crypto API implementation of WeCom (企业微信) callback encryption/decryption.
 * Zero Node-only crypto dependencies — runs natively on Cloudflare Workers.
 *
 * WeCom binary frame layout before AES-256-CBC encryption:
 *   random(16 bytes) + msg_len(4 bytes, big-endian uint32) + msg(UTF-8) + receiveid(CorpId UTF-8)
 * Padded using PKCS#7 with a 32-byte block size.
 * Key = base64Decode(EncodingAESKey + "=") (32 bytes)
 * IV  = key.slice(0, 16)
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const PKCS7_BLOCK_SIZE = 32;
const AES_BLOCK_SIZE = 16;

export function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToBase64(bytes: Uint8Array): string {
  // Process in chunks to avoid call stack limits on large images/payloads
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(""));
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function decodeAesKey(encodingAesKey: string): Uint8Array {
  const normalized = encodingAesKey.trim();
  const padded = normalized.endsWith("=") ? normalized : `${normalized}=`;
  const keyBytes = base64ToBytes(padded);
  if (keyBytes.length !== 32) {
    throw new Error(
      `Invalid EncodingAESKey: decoded length ${keyBytes.length}, expected 32 bytes`
    );
  }
  return keyBytes;
}

export function pkcs7Pad32(data: Uint8Array): Uint8Array {
  const remainder = data.length % PKCS7_BLOCK_SIZE;
  const padLen = remainder === 0 ? PKCS7_BLOCK_SIZE : PKCS7_BLOCK_SIZE - remainder;
  const padded = new Uint8Array(data.length + padLen);
  padded.set(data, 0);
  padded.fill(padLen, data.length);
  return padded;
}

export function pkcs7Unpad32(data: Uint8Array): Uint8Array {
  if (data.length === 0 || data.length % PKCS7_BLOCK_SIZE !== 0) {
    throw new Error(`Invalid padded data length: ${data.length}`);
  }
  const padLen = data[data.length - 1];
  if (padLen < 1 || padLen > PKCS7_BLOCK_SIZE || padLen > data.length) {
    throw new Error(`Invalid PKCS#7 padding byte: ${padLen}`);
  }
  for (let i = data.length - padLen; i < data.length; i++) {
    if (data[i] !== padLen) {
      throw new Error("Invalid PKCS#7 padding bytes");
    }
  }
  return data.subarray(0, data.length - padLen);
}

/**
 * Generates WeCom SHA-1 signature over sorted [token, timestamp, nonce, msgEncrypt].
 */
export async function generateSignature(
  token: string,
  timestamp: string,
  nonce: string,
  msgEncrypt: string
): Promise<string> {
  const sorted = [token, timestamp, nonce, msgEncrypt].sort().join("");
  const digest = await crypto.subtle.digest("SHA-1", textEncoder.encode(sorted));
  return bytesToHex(new Uint8Array(digest));
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies WeCom callback signature in constant time.
 */
export async function verifySignature(
  token: string,
  timestamp: string,
  nonce: string,
  msgEncrypt: string,
  msgSignature: string
): Promise<boolean> {
  const expected = await generateSignature(token, timestamp, nonce, msgEncrypt);
  return timingSafeEqualString(expected, msgSignature.trim().toLowerCase());
}

/**
 * Encrypts a plaintext string into WeCom Base64 AES-256-CBC ciphertext.
 * Handles 32-byte PKCS#7 padding on top of Web Crypto's built-in 16-byte PKCS#7 padding.
 */
export async function encryptWeComMessage(
  encodingAesKey: string,
  corpId: string,
  plaintext: string
): Promise<string> {
  const keyBytes = decodeAesKey(encodingAesKey);
  const iv = keyBytes.subarray(0, AES_BLOCK_SIZE);

  const randomBytes = new Uint8Array(16);
  crypto.getRandomValues(randomBytes);

  const msgBytes = textEncoder.encode(plaintext);
  const corpIdBytes = textEncoder.encode(corpId);

  const msgLenBytes = new Uint8Array(4);
  new DataView(msgLenBytes.buffer).setUint32(0, msgBytes.length, false); // big-endian

  const frame = new Uint8Array(
    randomBytes.length + msgLenBytes.length + msgBytes.length + corpIdBytes.length
  );
  let offset = 0;
  frame.set(randomBytes, offset);
  offset += randomBytes.length;
  frame.set(msgLenBytes, offset);
  offset += msgLenBytes.length;
  frame.set(msgBytes, offset);
  offset += msgBytes.length;
  frame.set(corpIdBytes, offset);

  const paddedFrame = pkcs7Pad32(frame);

  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-CBC" },
    false,
    ["encrypt"]
  );

  // Web Crypto AES-CBC always appends an extra 16-byte PKCS#7 block because paddedFrame
  // is already a multiple of 16 bytes. Stripping the last 16 bytes leaves the exact
  // AES-256-CBC encryption of paddedFrame.
  const encryptedWithExtraBlock = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-CBC", iv }, cryptoKey, paddedFrame)
  );
  const ciphertext = encryptedWithExtraBlock.subarray(
    0,
    encryptedWithExtraBlock.length - AES_BLOCK_SIZE
  );
  return bytesToBase64(ciphertext);
}

/**
 * Decrypts a WeCom Base64 AES-256-CBC ciphertext and validates trailing CorpId.
 */
export async function decryptWeComMessage(
  encodingAesKey: string,
  corpId: string,
  encryptedBase64: string
): Promise<string> {
  const keyBytes = decodeAesKey(encodingAesKey);
  const iv = keyBytes.subarray(0, AES_BLOCK_SIZE);
  const ciphertext = base64ToBytes(encryptedBase64);

  if (ciphertext.length === 0 || ciphertext.length % AES_BLOCK_SIZE !== 0) {
    throw new Error(`Invalid ciphertext length: ${ciphertext.length}`);
  }

  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "AES-CBC" },
    false,
    ["encrypt", "decrypt"]
  );

  // Synthesize a valid trailing 16-byte PKCS#7 padding block (all 0x10) so Web Crypto's
  // built-in AES-CBC decrypt accepts the WeCom ciphertext without padding errors.
  const lastBlock = ciphertext.subarray(ciphertext.length - AES_BLOCK_SIZE);
  const dummyPlaintext = new Uint8Array(AES_BLOCK_SIZE).fill(AES_BLOCK_SIZE);
  const dummyEncrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-CBC", iv: lastBlock },
      cryptoKey,
      dummyPlaintext
    )
  );
  const syntheticPaddingBlock = dummyEncrypted.subarray(0, AES_BLOCK_SIZE);

  const extendedCiphertext = new Uint8Array(ciphertext.length + AES_BLOCK_SIZE);
  extendedCiphertext.set(ciphertext, 0);
  extendedCiphertext.set(syntheticPaddingBlock, ciphertext.length);

  const paddedFrame = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-CBC", iv },
      cryptoKey,
      extendedCiphertext
    )
  );

  const frame = pkcs7Unpad32(paddedFrame);
  if (frame.length < 20) {
    throw new Error(`Decrypted WeCom frame too short: ${frame.length} bytes`);
  }

  const msgLen = new DataView(
    frame.buffer,
    frame.byteOffset + 16,
    4
  ).getUint32(0, false);

  const msgStart = 20;
  const msgEnd = msgStart + msgLen;
  if (msgEnd > frame.length) {
    throw new Error(
      `Invalid WeCom msg_len (${msgLen}) exceeds frame length (${frame.length})`
    );
  }

  const receiveId = textDecoder.decode(frame.subarray(msgEnd));
  if (receiveId !== corpId) {
    throw new Error(
      `WeCom CorpId mismatch: expected "${corpId}", got "${receiveId}"`
    );
  }

  return textDecoder.decode(frame.subarray(msgStart, msgEnd));
}
