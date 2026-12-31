import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, expect, test } from "vitest";
import { PolkaClient, ApiError } from "@polka/api-client";
let server: Server;
let client: PolkaClient;
beforeAll(async () => {
  server = createServer((request, response) => {
    response.setHeader("X-Request-ID", "test-request-17");
    if (request.url === "/html") {
      response.writeHead(502, { "Content-Type": "text/html" });
      response.end("<html>upstream unavailable</html>");
    } else if (request.url === "/broken-success") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end("invalid");
    } else {
      response.writeHead(403, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({ code: "forbidden", message: "Недостаточно прав", requestId: "test-request-17" }),
      );
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test HTTP server address is missing");
  client = new PolkaClient(`http://127.0.0.1:${address.port}`, async () => "synthetic-token");
});
afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
});
test("HTML upstream errors preserve status and requestId without leaking response content", async () => {
  const error = await client.request("/html").catch((error: unknown) => error);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ code: "unexpected_error", status: 502, requestId: "test-request-17" });
  expect((error as Error).message).not.toContain("<html>");
});
test("structured errors expose their requestId", async () => {
  await expect(client.request("/denied")).rejects.toMatchObject({
    code: "forbidden",
    status: 403,
    requestId: "test-request-17",
  });
});
test("malformed success responses use a controlled SDK error", async () => {
  await expect(client.request("/broken-success")).rejects.toMatchObject({
    code: "invalid_response",
    status: 200,
    requestId: "test-request-17",
  });
});
