// Vendored from ../prestrack/src/utils/hqid7.ts (keep in sync with the source).
// TypeScript port of https://github.com/Hypersequent/hqid7
//
// Generates UUIDv7 identifiers (RFC 9562) encoded as 23-character
// lexicographically sortable Base58 strings, formatted as "XXXXXXXXX_XXXXXXXXXXXXXX".

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

const BASE58_INDEX: Record<string, number> = (() => {
  const m: Record<string, number> = {};
  for (let i = 0; i < BASE58_ALPHABET.length; i++) {
    const ch = BASE58_ALPHABET[i];
    if (ch) m[ch] = i;
  }
  return m;
})();

export type UUID = Uint8Array;

function base58Encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;

  let num = 0n;
  for (const b of bytes) num = (num << 8n) | BigInt(b);

  let s = "";
  while (num > 0n) {
    const rem = Number(num % 58n);
    num = num / 58n;
    s = BASE58_ALPHABET[rem] + s;
  }

  return "1".repeat(zeros) + s;
}

function base58Decode(s: string): Uint8Array {
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;

  let num = 0n;
  for (const ch of s) {
    const v = BASE58_INDEX[ch];
    if (v === undefined) throw new Error("hqid7 base58: invalid character");
    num = num * 58n + BigInt(v);
  }

  const tail: number[] = [];
  while (num > 0n) {
    tail.unshift(Number(num & 0xffn));
    num >>= 8n;
  }

  const out = new Uint8Array(zeros + tail.length);
  for (let i = 0; i < tail.length; i++) out[zeros + i] = tail[i] ?? 0;
  return out;
}

function buildUuid(milliseconds: bigint, precisionBits: number): UUID {
  const bytes = new Uint8Array(16);

  // 48-bit timestamp | 4-bit version (0b0111) | 12-bit sub-ms precision
  let high =
    (milliseconds << 16n) | (7n << 12n) | BigInt(precisionBits & 0xfff);
  for (let i = 7; i >= 0; i--) {
    bytes[i] = Number(high & 0xffn);
    high >>= 8n;
  }

  // 64 random bits with top two bits forced to 0b10 (RFC 9562 variant)
  const rand = new Uint8Array(8);
  crypto.getRandomValues(rand);
  rand[0] = ((rand[0] ?? 0) & 0x3f) | 0x80;
  bytes.set(rand, 8);

  return bytes;
}

export function fromTime(date: Date): UUID {
  return buildUuid(BigInt(date.getTime()), 0);
}

export function uuid7(): UUID {
  // Use high-resolution time for 12-bit sub-millisecond precision.
  const nowMs = performance.timeOrigin + performance.now();
  const whole = Math.floor(nowMs);
  const sub = nowMs - whole;
  const precisionBits = Math.floor(sub * 4096) & 0xfff;
  return buildUuid(BigInt(whole), precisionBits);
}

export function encodeBase58(u: UUID): string {
  if (u.length !== 16) throw new Error("hqid7: UUID must be 16 bytes");
  let s = base58Encode(u);
  if (s.length < 22) s = "1".repeat(22 - s.length) + s;
  return `${s.slice(0, 9)}_${s.slice(9)}`;
}

export function decodeBase58(s: string): UUID {
  if (s.length !== 23) throw new Error("hqid7 base58: invalid length");
  if (s[9] !== "_") throw new Error("hqid7 base58: invalid separator");

  const joined = s.slice(0, 9) + s.slice(10);
  let d = base58Decode(joined);
  if (d.length > 16) d = d.slice(d.length - 16);
  if (d.length < 16) {
    const padded = new Uint8Array(16);
    padded.set(d, 16 - d.length);
    d = padded;
  }
  return d;
}

export function newString(): string {
  return encodeBase58(uuid7());
}
