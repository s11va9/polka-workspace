import { randomUUID } from "node:crypto";
import { Errors } from "./errors.js";
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import helmet from "@fastify/helmet";
import { pool } from "@polka/db";
import { AppModule } from "./app.module.js";
import { attachRealtime } from "./realtime.js";
const adapter = new FastifyAdapter({ bodyLimit: 65536, logger: false, genReqId: () => randomUUID() });
const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
  logger: ["error", "warn"],
});
adapter.getInstance().addHook("onRequest", (request, reply, done) => {
  reply.header("X-Request-ID", request.id);
  done();
});
await app.register(helmet);
app.enableCors({
  origin: process.env.WEB_ORIGIN ?? "http://localhost:4173",
  methods: ["GET", "POST", "PATCH", "OPTIONS"],
  allowedHeaders: ["Authorization", "Content-Type"],
  exposedHeaders: ["X-Request-ID"],
});
app.useGlobalFilters(new Errors());
await app.listen(Number(process.env.PORT ?? 3000), "0.0.0.0");
const closeRealtime = await attachRealtime(app.getHttpServer());
console.log("Polka API ready");
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  await closeRealtime();
  await app.close();
  await pool.end();
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
