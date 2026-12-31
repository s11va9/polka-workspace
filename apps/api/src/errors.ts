import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import { z } from "@polka/contracts";
import { DomainError } from "@polka/kernel";
type RequestContext = { id: string; method: string; routeOptions?: { url?: string } };
type ReplyContext = {
  header: (name: string, value: string) => ReplyContext;
  status: (status: number) => { send: (body: unknown) => void };
};
const codes: Record<number, string> = {
  400: "validation_error",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  405: "method_not_allowed",
  409: "conflict",
  413: "payload_too_large",
  415: "unsupported_media_type",
  422: "validation_error",
  429: "rate_limited",
};
@Catch()
export class Errors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const request = context.getRequest<RequestContext>();
    const reply = context.getResponse<ReplyContext>();
    const frameworkStatus =
      error instanceof HttpException
        ? error.getStatus()
        : typeof error === "object" && error !== null && "statusCode" in error
          ? error.statusCode
          : undefined;
    const status =
      error instanceof DomainError
        ? error.status
        : error instanceof z.ZodError
          ? 400
          : typeof frameworkStatus === "number" &&
              Number.isInteger(frameworkStatus) &&
              frameworkStatus >= 400 &&
              frameworkStatus <= 599
            ? frameworkStatus
            : 500;
    const code =
      error instanceof DomainError
        ? error.code
        : (codes[status] ?? (status >= 500 ? "server_error" : "request_error"));
    const record = {
      requestId: request.id,
      method: request.method,
      // Log the route template, never URL query values, credentials, input or exception messages.
      route: request.routeOptions?.url ?? "[unmatched]",
      errorClass: error instanceof Error ? error.constructor.name : "UnknownError",
    };
    if (status >= 500) console.error("api_request_failed", record);
    else console.warn("api_request_rejected", record);
    reply
      .header("X-Request-ID", request.id)
      .status(status)
      .send({
        code,
        message:
          error instanceof DomainError
            ? error.message
            : status === 400
              ? "Проверьте введённые данные"
              : "Не удалось выполнить запрос",
        requestId: request.id,
      });
  }
}
