import { createHmac, randomBytes } from "node:crypto";

/** TOTP (RFC 6238) / HOTP (RFC 4226) com SHA-1, 6 dígitos e passo de 30 s — compatível com apps autenticadores. */

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.replace(/=+$/, "").replace(/\s/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx === -1) throw new Error("Invalid base32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function hotp(secret: Buffer, counter: number, digits = 6, algo: "sha1" | "sha256" | "sha512" = "sha1"): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac(algo, secret).update(msg).digest();
  const offset = h[h.length - 1] & 0x0f;
  const bin = ((h[offset] & 0x7f) << 24) | (h[offset + 1] << 16) | (h[offset + 2] << 8) | h[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export function totpAt(secretB32: string, timeMs: number, step = 30): string {
  return hotp(base32Decode(secretB32), Math.floor(timeMs / 1000 / step));
}

/**
 * Verifica o código aceitando ±1 passo de tolerância de relógio.
 * Retorna o passo usado (para bloquear reutilização) ou null.
 */
export function verifyTotp(secretB32: string, code: string, nowMs: number, lastUsedStep: number | null, window = 1): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const secret = base32Decode(secretB32);
  const current = Math.floor(nowMs / 1000 / 30);
  for (let delta = -window; delta <= window; delta++) {
    const step = current + delta;
    if (lastUsedStep !== null && step <= lastUsedStep) continue; // anti-replay
    if (hotp(secret, step) === code) return step;
  }
  return null;
}

export function otpauthUrl(secretB32: string, accountEmail: string, issuer = "ONOOBI LIFE"): string {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  return `otpauth://totp/${label}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}
