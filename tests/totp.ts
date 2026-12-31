// RFC 6238 TOTP (SHA1, 6 digits, 30 s) as configured in the realm; used only by tests.
import { createHmac } from "node:crypto";
function code(key: Buffer, now: number) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const hash = createHmac("sha1", key).update(message).digest();
  const offset = hash[hash.length - 1]! & 0xf;
  return ((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, "0");
}
// Keycloak keeps the secret as text and uses its UTF-8 bytes as the HMAC key.
export function totp(secret = process.env.POLKA_TOTP_SECRET ?? "", now = Date.now()) {
  return code(Buffer.from(secret, "utf8"), now);
}
// The setup page shows the same key as spaced Base32.
export function totpFromBase32(key: string, now = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of key.replace(/[\s=]/g, "").toUpperCase())
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  return code(Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2))), now);
}
