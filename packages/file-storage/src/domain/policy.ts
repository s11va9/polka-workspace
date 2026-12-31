import { createHash } from "node:crypto";
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const PART_BYTES = 5 * 1024 * 1024;
export type FileContentType =
  "text/plain" | "image/png" | "image/jpeg" | "application/pdf" | "application/octet-stream";
export function inspectBytes(bytes: Uint8Array, declared: FileContentType, size: number, checksum: string) {
  if (bytes.length !== size || size <= 0 || size > MAX_FILE_BYTES) return "size" as const;
  if (createHash("sha256").update(bytes).digest("hex") !== checksum) return "checksum" as const;
  const header = Buffer.from(bytes.subarray(0, 16));
  const valid =
    declared === "image/png"
      ? header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : declared === "image/jpeg"
        ? header[0] === 255 && header[1] === 216 && header[2] === 255
        : declared === "application/pdf"
          ? header.subarray(0, 5).toString("ascii") === "%PDF-"
          : declared === "application/octet-stream"
            ? true
            : validText(bytes);
  return valid ? null : ("content_type" as const);
}
function validText(bytes: Uint8Array) {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text);
  } catch {
    return false;
  }
}
