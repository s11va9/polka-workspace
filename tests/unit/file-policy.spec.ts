import { test, expect } from "vitest";
import { FileUploadIntentSchema } from "@polka/contracts";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { inspectBytes, createClamAvScanner } from "../../packages/file-storage/src/index.js";
const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
test("file bytes match declared size/checksum/content policy; binary text and MIME spoof rejected", () => {
  const text = Buffer.from("Документ команды\n");
  expect(inspectBytes(text, "text/plain", text.length, hash(text))).toBeNull();
  expect(inspectBytes(text, "application/pdf", text.length, hash(text))).toBe("content_type");
  expect(inspectBytes(text, "text/plain", text.length + 1, hash(text))).toBe("size");
  expect(inspectBytes(text, "text/plain", text.length, "0".repeat(64))).toBe("checksum");
  const invalid = Buffer.from([255, 0]);
  expect(inspectBytes(invalid, "application/octet-stream", invalid.length, hash(invalid))).toBeNull();
  expect(
    FileUploadIntentSchema.parse({
      commandId: randomUUID(),
      payload: {
        projectId: randomUUID(),
        taskId: null,
        filename: "report.docx",
        contentType: "application/octet-stream",
        size: invalid.length,
        sha256: hash(invalid),
      },
    }).payload.contentType,
  ).toBe("application/octet-stream");
  expect(inspectBytes(invalid, "text/plain", invalid.length, hash(invalid))).toBe("content_type");
});
// Protocol stub only. This is not evidence that a real antivirus engine detected malware.
test("Clamd adapter reads chunk framing and fails closed on ERROR, stale definitions, incomplete response", async () => {
  let result = "stream: OK",
    version = `ClamAV 1.4.3/12345/${new Date().toUTCString()}`,
    streamed = Buffer.alloc(0),
    terminated = true;
  const server = createServer((socket) => {
    let data = Buffer.alloc(0),
      command: string | undefined;
    socket.on("data", (chunk) => {
      data = Buffer.concat([data, chunk]);
      if (!command) {
        const end = data.indexOf(0);
        if (end < 0) return;
        command = data.subarray(0, end).toString();
        data = data.subarray(end + 1);
        if (command === "zVERSIONCOMMANDS") {
          socket.end("ClamAV 1.4.3 COMMANDS: INSTREAM VERSION\0");
          return;
        }
        if (command === "zVERSION") {
          socket.end(version + "\0");
          return;
        }
      }
      if (command !== "zINSTREAM") return;
      while (data.length >= 4) {
        const n = data.readUInt32BE(0);
        if (data.length < 4 + n) return;
        if (!n) {
          socket.end(result + (terminated ? "\0" : ""));
          return;
        }
        streamed = Buffer.concat([streamed, data.subarray(4, 4 + n)]);
        data = data.subarray(4 + n);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("no port");
    const scanner = createClamAvScanner({ CLAMAV_HOST: "127.0.0.1", CLAMAV_PORT: String(address.port) });
    const bytes = Buffer.alloc(65536 + 127, 42);
    expect(await scanner.scan(bytes)).toEqual({ clean: true, engine: "1.4.3/12345" });
    expect(streamed).toEqual(bytes);
    result = "stream: Eicar-Signature FOUND";
    expect((await scanner.scan(bytes)).clean).toBe(false);
    result = "stream: size limit exceeded ERROR";
    await expect(scanner.scan(bytes)).rejects.toThrow("file_scanner_failed");
    terminated = false;
    await expect(scanner.scan(bytes)).rejects.toThrow("file_scanner_incomplete_response");
    terminated = true;
    version = "ClamAV 1.4.3/12345/2020-01-01T00:00:00Z";
    await expect(scanner.scan(bytes)).rejects.toThrow("file_scanner_definitions_stale");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
