import { connect, type Socket } from "node:net";
import { MAX_FILE_BYTES } from "../domain/policy.js";
export interface ScannerPort {
  scan(bytes: Uint8Array): Promise<{ clean: boolean; engine: string }>;
}
// Clamd INSTREAM: https://docs.clamav.net/manual/Usage/ClamdProtocol.html
// The daemon is unauthenticated; infra must expose it only on the private worker network.
async function exchange(host: string, port: number, command: string, bytes?: Uint8Array) {
  return new Promise<string>((resolve, reject) => {
    const socket = connect({ host, port });
    let response = Buffer.alloc(0),
      settled = false,
      submitted = bytes === undefined;
    const deadline = setTimeout(() => fail(new Error("file_scanner_timeout")), 30000);
    const finish = (error?: Error) => {
      clearTimeout(deadline);
      socket.destroy();
      if (settled) return false;
      settled = true;
      if (error) reject(error);
      return true;
    };
    const fail = (error: Error) => {
      finish(error);
    };
    socket.on("error", () => fail(new Error("file_scanner_unavailable")));
    socket.on("close", () => {
      if (!settled) fail(new Error("file_scanner_incomplete_response"));
    });
    socket.on("data", (chunk) => {
      response = Buffer.concat([response, chunk]);
      if (response.length > 4096) {
        fail(new Error("file_scanner_response_too_large"));
        return;
      }
      const end = response.indexOf(0);
      if (end >= 0) {
        if (response.length !== end + 1) {
          fail(new Error("file_scanner_multiple_responses"));
          return;
        }
        if (!submitted) {
          fail(new Error("file_scanner_premature_response"));
          return;
        }
        if (finish()) resolve(response.subarray(0, end).toString("utf8"));
      }
    });
    socket.on("connect", () => {
      void (async () => {
        await write(socket, Buffer.from("z" + command + "\0"));
        if (!bytes) return;
        for (let i = 0; i < bytes.length; i += 65536) {
          const part = bytes.subarray(i, i + 65536),
            length = Buffer.alloc(4);
          length.writeUInt32BE(part.length);
          await write(socket, length);
          await write(socket, part);
        }
        submitted = true;
        await write(socket, Buffer.alloc(4));
      })().catch(() => fail(new Error("file_scanner_write_failed")));
    });
  });
}
async function write(socket: Socket, bytes: Uint8Array) {
  return new Promise<void>((resolve, reject) =>
    socket.write(bytes, (error) => (error ? reject(error) : resolve())),
  );
}
export function createClamAvScanner(env: NodeJS.ProcessEnv): ScannerPort {
  const host = env.CLAMAV_HOST ?? "clamav",
    port = Number(env.CLAMAV_PORT ?? "3310");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("file_scanner_port_invalid");
  return {
    async scan(bytes) {
      if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw new Error("file_scanner_size_invalid");
      const supported = await exchange(host, port, "VERSIONCOMMANDS");
      if (!/\bINSTREAM\b/u.test(supported)) throw new Error("file_scanner_protocol_unsupported");
      const version = await exchange(host, port, "VERSION");
      const match = /^ClamAV ([0-9.]+)\/(\d+)\/(.+)$/u.exec(version),
        at = match ? Date.parse(match[3]!) : NaN;
      if (!match || !Number.isFinite(at) || at > Date.now() + 3600000 || Date.now() - at > 7 * 86400000)
        throw new Error("file_scanner_definitions_stale");
      const verdict = await exchange(host, port, "INSTREAM", bytes);
      const engine = `${match[1]}/${match[2]}`;
      if (verdict === "stream: OK") return { clean: true, engine };
      if (/^stream: .+ FOUND$/u.test(verdict)) return { clean: false, engine };
      throw new Error("file_scanner_failed"); // timeout, ERROR, malformed and limit errors are never clean.
    },
  };
}
