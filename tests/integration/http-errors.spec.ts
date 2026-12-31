import "reflect-metadata";
import { Controller, Module, Get, Post, ForbiddenException, ConflictException } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, expect, test, vi } from "vitest";
import { Errors } from "../../apps/api/src/errors.js";
@Controller("probe")
class Probe {
  @Get("forbidden") forbidden() {
    throw new ForbiddenException();
  }
  @Get("conflict") conflict() {
    throw new ConflictException();
  }
  @Get("failure") failure() {
    throw new Error("synthetic-private-message");
  }
  @Post("body") body() {
    return { ok: true };
  }
}
@Module({ controllers: [Probe] })
class ProbeModule {}
let app: NestFastifyApplication;
let baseURL: string;
beforeAll(async () => {
  app = await NestFactory.create<NestFastifyApplication>(
    ProbeModule,
    new FastifyAdapter({ bodyLimit: 256, logger: false, genReqId: () => randomUUID() }),
    { logger: false },
  );
  app.useGlobalFilters(new Errors());
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address() as { port: number };
  baseURL = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => {
  await app.close();
});
test.each([
  ["forbidden", 403, "forbidden"],
  ["conflict", 409, "conflict"],
] as const)("preserves the framework %s status and code", async (path, status, code) => {
  const response = await fetch(`${baseURL}/probe/${path}`);
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ code });
});
test("oversized request bodies return controlled 413 rather than 500", async () => {
  const response = await fetch(`${baseURL}/probe/body`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "x".repeat(2048) }),
  });
  expect(response.status).toBe(413);
  expect(await response.json()).toMatchObject({ code: "payload_too_large" });
});
test("500 response, header and safe log share one server requestId", async () => {
  const logger = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const response = await fetch(`${baseURL}/probe/failure`, {
      headers: { "X-Request-ID": "client-spoofed" },
    });
    const body = (await response.json()) as { code: string; requestId: string };
    expect(response.status).toBe(500);
    expect(body.code).toBe("server_error");
    expect(body.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(response.headers.get("X-Request-ID")).toBe(body.requestId);
    expect(logger).toHaveBeenCalledWith(
      "api_request_failed",
      expect.objectContaining({ requestId: body.requestId, route: "/probe/failure", errorClass: "Error" }),
    );
    expect(JSON.stringify(logger.mock.calls)).not.toContain("synthetic-private-message");
    expect(JSON.stringify(body)).not.toContain("synthetic-private-message");
  } finally {
    logger.mockRestore();
  }
});
