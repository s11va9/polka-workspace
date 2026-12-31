# Модель предметной области

| Объект | Ответственный модуль | Связи / инвариант |
|---|---|---|
| Organization, User, Group, Membership, Role | identity/workspace | Один корпоративный контур; membership и пользователь разные сущности |
| Shelf, ShelfItem, Shortcut | workspace | Одна основная полка объекта, shortcuts в других; shortcut не меняет ACL |
| Project, Workflow, WorkflowState | workspace/tasks | Project задаёт canonical workflow; состояние имеет stable ID |
| Task, TaskAssignee, TaskFollower | tasks | Canonical ownerProject, version, stable key, состояния workflow |
| TaskHierarchy, ChecklistItem, TaskLink | tasks | Дерево и граф blocking не имеют циклов; checklist не автоматически равен Task |
| FieldDefinition, TaskFieldValue | tasks | Stable field ID и тип; schema migration не молчаливое удаление значений |
| ProjectBoard, BoardColumn, canonical TaskPlacement | tasks | Один boardId/columnId у canonical task; source ACL, версии, workflow и decimal rank атомарны |
| BoardSnapshot, View, QuerySpec, DataSource | views | Проекция публичных ports tasks; зеркальное размещение будущего F-040 не меняет canonical workflow |
| DataSource, View, QuerySpec | views/databases | Typed adapters, validated AST, ACL и cursor на сервере |
| Page, PageTree, BlockRef | documents | Вложенные страницы; content schema version и original ACL |
| DocumentUpdate, DocumentCheckpoint, DocumentSnapshot | documents | Checkpoint + tail загружаются в одном MVCC snapshot; immutable версии сохраняются отдельно |
| Database, PropertyDefinition, Record, PropertyValue | databases | Пользовательский реестр с typed values; record имеет свою page |
| Relation, ComputedProperty | databases | Dependency graph, limits/cycle checks; derived ACL не шире source |
| Thread, Message, Reaction, ReadMarker | messages | ClientMessageId uniqueness; доступ через conversation scope |
| Attachment, UploadSession, FileVersion | files | Pending → scanning → available/quarantined; original filename только metadata |
| Dependency, Calendar, Milestone, ScheduleRun | planning | Explicit FS/SS/FF/SF+lag; inputVersion, deterministic output |
| ResourceAssignment, Availability, Scenario, Baseline | planning/analytics | Capacity и allocations; сценарий не published plan; baseline immutable |
| Timer, TimeEntry, Estimate | time | Один активный timer/user; seconds и Decimal, audit исправлений |
| Rule, Trigger, Action, Execution | automation | Versioned typed AST, actor, effect key, budgets и execution log |
| Contact, Company, Pipeline, Deal, Activity | crm | Decimal money+currency; isolated ACL; связь с project не grant |
| InboxItem, Timebox, ExternalEvent | inbox/integrations | Timebox не меняет due date; external ID и sync token стабильны |
| Notification, Delivery | notifications | Preference + current permission; deduplication per effect/channel |
| AuditEvent, OutboxEvent, IdempotencyRecord | identity/foundation | Append audit, transaction boundary, retention по policy |

## Правила хранения

UUID для внутренних identifiers, human-readable keys отдельно. UTC timestamps для моментов; date-only и timezone явно для календарей. Money — Decimal minor unit/scale плюс currency, не floating point. Rank вычисляется сервером, reorder conflicts проверяются; периодический rebalance прозрачен клиенту.

Core task fields — обычные indexed columns. Custom values хранятся типизированно с проверяемой definition; выбор typed value tables/JSONB+indexed projections закрепляется spike S00/S06 по одинаковому benchmark. Query compiler работает по whitelist fields и не принимает произвольный SQL. Нет обещания индексировать каждое возможное значение без лимита.

В schema каждого модуля есть org_id/scope_id, foreign keys, uniqueness, version/check constraints и planned indexes. Иерархия task/page имеет отдельную стратегию traversal и cycle checking; не обходить всю компанию для выдачи одной страницы. Cross-org uniqueness недостаточна для object ACL.

## Семантика зеркал

Canonical task хранит один статус в workflow owning project. Source board column может отображать этот status. Mirror placement хранит только task reference и расположение в представлении. Перенос mirror вызывает явную разрешённую command изменения source status либо меняет только локальный rank; поведение обозначено в UI. Отфильтрованная сводка динамическая, membership в ней не даёт право читать источник.

## Гибкие базы и задачи

Task и Record — разные aggregates. Общие views, связи и rich pages объединяют UX, но не заставляют task стать безтиповой строкой. Schema-specific adapters реализуют query, permissions, field descriptors и доступные commands. Relations могут связывать Task/Record/Project через object references; доступ к названию/значению всегда проверяется у источника.
