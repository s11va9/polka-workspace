# Модель доступа

Компания объединяет учётные записи. Каждый пользователь видит на своей полке только проекты с действующим участием. Ссылка на задачу, страницу или запись сама по себе не даёт прав на объект.

Доступ зависит от роли, области действия и явных разрешений и запретов. [Правила проектных ролей](../../packages/identity-port/src/policy.ts) применяются к текущему составу проекта. Личная страница доступна только её владельцу. Для проектной страницы действуют права исходного проекта. Администратор учётных записей не получает доступ к содержимому всех проектов. Для закрытого дочернего объекта наследование прерывается. По умолчанию доступ запрещён. Явный запрет имеет приоритет над унаследованным разрешением.

Capabilities: read, create, edit_fields, change_status, manage_structure, comment, attach, share, export, manage_members, administer. Они различаются: право читать задачу не даёт export всего проекта; право на workflow не даёт исправлять time entries любого сотрудника.

Каждый query получает actor/scope, применяет ACL **до** filtering/pagination/count. Каждый command проверяет текущие права и invariants. Право на источник обязательно у зеркала, synced block, relation title, rollup, AI chunk, notification и preview attachment. Производные значения из недоступных источников возвращаются restricted, а не вычисляются и затем маскируются поверх UI.

## Где проверять

| Канал | Требование |
|---|---|
| REST query/command | Object ID не обходит permission; отрицательный тест с чужим ID |
| View, summary, dashboard | ACL для строк, count, group totals и drill-down |
| WebSocket/collab | Authenticate join, validate updates, current recipients; revoke disconnects subscriptions |
| Search/autocomplete | Не раскрывать snippet, заголовок, total count, facets, историю запросов |
| Export/import | Scope и source identity, download recheck, sanitized CSV, inaccessible mapping report |
| MinIO download | Выдать URL только после ACL; private buckets и short TTL |
| Notification/email | Recheck delivery, минимальный payload; исключённый actor не получает историю |
| AI | Retrieval/filter before prompt; tools применяют обычные capabilities и audit |
| Cache/replica | Permission version/actor scope в key; invalidation на revoke; устаревшая реплика не авторитет для ACL |

Short-lived signed GET остаётся действующим до expiry после revoke. Для объектов, требующих немедленного отзыва, скачивание идёт через authenticated gateway с текущей ACL вместо прямого signed URL. Этот tradeoff документируется в policy, а не скрывается обещанием моментального отзыва.

[Матрица проверок доступа](../../tests/permissions/s01-matrix.spec.ts) охватывает администратора, руководителя проекта, участников, гостя, отключённого и постороннего пользователя. Каждый модуль добавляет свои положительные и отрицательные проверки в `tests/permissions/`. Правила действуют и для внутренних API и фоновых задач.
