# Контракты API и событий

Source of truth: `packages/contracts/src/<module>/*.schema.ts` с Zod input/output/error schemas. Генерация OpenAPI и SDK не допускает ручного расхождения DTO. Domain model отдельно от transport/Drizzle. Все публичные schemas versioned; несовместимое изменение проходит migration/compatibility review.

Команды: `POST /api/v1/tasks`, `PATCH /api/v1/tasks/:id`, `POST /api/v1/tasks/:id/transitions`, `POST /api/v1/uploads`, `POST /api/v1/imports/dry-run`. Query endpoints принимают validated QuerySpec и cursor. Нельзя передавать клиентскую строку SQL, arbitrary formula JS или unlimited page size.

```json
{
  "commandId": "UUID",
  "expectedVersion": 12,
  "payload": { "dueDate": "2026-10-20", "timezone": "Asia/Bangkok" }
}
```

Idempotency-Key scoped by actor+command type. Результат операции и mutation сохраняются атомарно; одинаковый key с отличающимся input отвергается. expectedVersion обязателен для чувствительного concurrent update; конфликт содержит актуальную версию и безопасное объяснение без закрытых данных. Для полей допускается policy merge по разным fields, явно заданная сервером.

Error envelope: code, message, requestId, fieldErrors, safe details. Коды unauthorized/forbidden/not_found/validation/conflict/rate_limited имеют единый UX. Внешнему пользователю existence закрытого объекта не раскрывается.

Event envelope: eventId, eventType, schemaVersion, aggregateId, aggregateVersion, organizationId, scopeId, actorId, occurredAt, correlationId, causationId, payload. Payload минимальный; sensitive fields не публикуются в общий channel. Examples: task.created/v1, task.updated/v1, message.created/v1, file.available/v1, page.snapshot.created/v1, automation.executed/v1.

Outbox — durability; Valkey/pubsub — delivery hint. Consumers хранят effect key/eventId и умеют повтор. Jobs не обещают end-to-end exactly once. Remote webhook имеет HMAC, replay window, backoff и SSRF validation; outbound destination whitelist и запрет internal metadata endpoints.

API version change, migration и event compatibility фиксируются в handoff. CI заново генерирует SDK и падает при diff, если generated artifact не обновлён.
