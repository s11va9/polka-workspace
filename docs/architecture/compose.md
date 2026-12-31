# Docker Compose для ПОЛКИ

Для разработки, staging и production используется Docker Compose. Все app/infrastructure runtime в контейнерах, также build/test jobs; локальные Node.js/pnpm не обязательны. Конкретные версии Docker Engine/Compose plugin закрепляются в S00.

## Окружения

| Контур | Размещение | Применение |
|---|---|---|
| Dev/CI | Один Docker host, base+dev overrides | Hot reload, fixtures, контейнерные build/typecheck/tests |
| MVP/pilot | Один сервер, base+prod overrides | Private volumes/secrets, TLS, backups; допустимый SPOF явно принят для пилота |
| Production HA | Compose projects по ролям на независимых серверах | Surviving app replicas, redundant edge, PG HA, distributed MinIO, Valkey HA |

Один сервер способен обслуживать существенную нагрузку при достаточных CPU/RAM/IO, однако результат проверяем на нашем workload. 1 000 active sessions не требует Kubernetes автоматически. Число пользователей и отказоустойчивость — разные параметры.

## Планируемые файлы

- `infra/compose/compose.yml` — single-host base services и networks.
- `compose.dev.yml` — dev overrides, container builds/hot reload, test services.
- `compose.prod.yml` — hardened single-host pilot: immutable images, limits, logging, restart и TLS/secret references.
- `compose.app.yml`, `compose.edge.yml`, `compose.postgres.yml`, `compose.minio.yml`, `compose.monitoring.yml` — самостоятельные role-specific deployments на соответствующих hosts. Их не объединяем поверх полного single-host base, чтобы не запускать локальную БД на каждом app node.
- `compose.ops.yml` — явные one-shot migration/backup/restore jobs; destructive restore не запускается обычным up.
- `env/<role>.env.example` — node identity, endpoints и несекретные параметры. Реальные secrets не в git.
- `scripts/deploy/validate-compose.sh`, `deploy.sh` — preflight/config и управляемые последовательные операции.

Примеры будущих команд после S00: `docker compose -f infra/compose/compose.yml -f infra/compose/compose.dev.yml up -d` для dev; base+prod для пилота; `docker compose --env-file <host-config> -f infra/compose/compose.app.yml up -d` на app host. Базовый dev YAML уже реализован в S00; role-specific production YAML появятся по плану до production gate.

## Межсерверная работа и HA

Каждый host имеет собственный Docker daemon и Compose project. Соединения между nodes идут через private routable addresses/stable DNS и TLS; container service names/bridge networks действуют внутри своего host/project, а не автоматически на всём кластере.

App/API/worker/collab replicas размещены минимум на двух независимых hosts, target R1 — три. Load balancer проверяет readiness и исключает недоступный host. Worker consumers идемпотентны; collab/websocket reconnect имеет durable recovery. Compose не восстанавливает replica на другом host автоматически; у оставшихся instances должна быть проверенная capacity, восстановление node — отдельный runbook.

PG failover обеспечивает выбранный HA manager и его quorum store/fencing/synchronous policy, не restart контейнера. MinIO distributed endpoints и disks имеют стабильную identity; потеря узла и healing проверяются отдельно. Valkey HA также требует собственного согласованного механизма. Запуск этих компонентов в контейнерах не меняет их quorum/data-safety требования.

## Операционные правила

Pinned image digests, build provenance, отдельные internal/public networks; наружу только ingress, S3 download при принятой policy. Volumes для PG/MinIO закреплены за node; не использовать ephemeral container filesystem для durable data. Healthchecks/readiness, retry подключения внутри приложения, CPU/memory budgets и log rotation обязательны. `depends_on: service_healthy` помогает начальному запуску; healthcheck сам по себе не перезапускает unhealthy process и не заменяет recovery.

Release: preflight/backup status → одна migration job с DB advisory lock → drain одного app host → pull pinned images/update → readiness/smoke → возврат в LB → следующий host. Обычный compose up может пересоздать контейнер с паузой; непрерывность обеспечиваем поузловым rollout и оставшейся capacity, а не обещаем её одной командой. DB/MinIO upgrades идут отдельно по quorum-safe runbook. Не использовать down -v в deployment scripts; rollback приложения только при schema compatibility.

## Приёмка

В S00 — clean checkout/container build/start, `docker compose config`, health/retry tests и документированная схема prod roles. В S20 — реальные независимые nodes, mixed workload 1 000 active sessions, host loss, PG failover, MinIO degraded/healing, controlled rollout/rollback и полный backup/restore. Способ поставки меняется, SLO и критерии завершения сохраняются.

Источники: [Compose production](https://docs.docker.com/compose/how-tos/production/), [startup/health conditions](https://docs.docker.com/compose/how-tos/startup-order/). Docker Swarm — отдельный cluster runtime, не скрытая часть compose up: [Swarm](https://docs.docker.com/engine/swarm/).
