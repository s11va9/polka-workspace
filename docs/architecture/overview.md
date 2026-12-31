# Архитектура и границы

Модульный монолит: единые deployment artifacts и одна доменная транзакционная база, но явные владельцы таблиц/команд. Три независимо масштабируемых процесса: API, worker и collab. Web — отдельный static application. Этот разрез упрощает разработку агентами и позволяет изолировать тяжёлые операции.

```mermaid
flowchart LR
  U[Web / PWA] --> A[API: commands + queries]
  U --> C[Collaborative service]
  U --> S[MinIO: signed upload]
  I[OIDC IdP] --> A
  A --> P[(PostgreSQL)]
  C --> P
  P --> W[Worker: outbox + pg-boss]
  W --> V[Valkey fan-out]
  V --> A
  V --> C
  W --> S
  W --> E[Email / calendar / chat / AI ports]
```

## Путь изменения задачи

Actor/session → runtime input validation → object ACL → expectedVersion/idempotency → domain invariant → transaction(task + audit + outbox + operation result) → commit → HTTP result. Worker выполняет effects по committed outbox; websocket доставляет version/invalidation. Клиент при разрыве связи сверяет durable truth через API.

Cross-module use case координирует публичные ports в общей UnitOfWork, когда требуется атомарность. Например создание project+owner membership выполняется одной транзакцией. Email/LLM/S3 network call не выполняются внутри открытой SQL-транзакции. Внешние effects имеют state machine и компенсации.

## Разрешённые зависимости

`web → api-client/contracts/ui/editor/view-engine`. `transport → application → domain`. Infrastructure реализует domain/application ports; dependency injection собирает их в module registry. `domain` не импортирует Nest/React/Drizzle. Другой модуль вызывает public application port, а не чужой repository. Общий kernel содержит IDs, money, clock и pagination, а не все бизнес-объекты.

Boundaries проверяются lint/import rules. View-engine зависит от DataSource interface и Query AST. TaskDataSource и RecordDataSource сохраняют свои схемы, команды и permissions. Нельзя свести весь продукт к одному JSONB document и выполнять произвольные клиентские фильтры после загрузки всех строк.

## Разделение масштабирования

API scaled по RPS/latency; collab по connections/doc updates; workers по queue age/CPU; PG по query budgets/indexes/IOPS; MinIO по object capacity/throughput. Read replicas полезны для допустимо устаревшей аналитики, но read-after-write задач и проверка актуальных прав идут через primary/согласованный cache.

Архитектурное расширение начинается с measured bottleneck. Analytics replica/OpenSearch/отдельный solver выделяются без передачи источника истины в UI. Конфигурация масштабирования и нагрузки — отдельные gates, не обещание из диаграммы.
