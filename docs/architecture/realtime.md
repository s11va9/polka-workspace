# Совместная работа и сохранность

## Задачи и сообщения

Изменение task идёт через server command и SQL transaction. WebSocket уведомляет о committed version. Клиент применяет optimistic UI с pending/confirmed/failed/conflict states; success после server commit. Сообщения имеют durable thread sequence и clientMessageId. F-019 после ready/reconnect инвалидирует authorized REST queries и возвращает чат на latest page с current task/message versions, не теряя drafts/held command IDs. Последние 50 roots или replies приходят со стабильным sequence cursor; более ранние доступны pagination. Ephemeral pubsub не является историей и не обещает автоматическую выгрузку неограниченного offline backlog.

F-019 MVP: один API process, PG LISTEN hints, deduplicated actor/session batch SQL перед каждым event. Scope cache ограничен 2048 scopes, служит для revoke/presence, а не разрешения payload по stale ACL. Sweep каждые 5 секунд плюс время SQL/обхода; scope idle TTL 60 секунд. Logout/disable закрывают сокеты; max buffered output 2 MiB и ping/pong 30 секунд. Project presence — one scope/socket, unique users, до 200 UUID и total без имён, heartbeat 15 секунд, TTL 45 секунд плюс sweep, join burst coalescing 25 ms. Roster публикуется только после current ACL. Фактический тест 1000 sockets одного actor — отдельный fan-out proof, не общая capacity validation.

Production F-088 fan-out через Valkey соединяет несколько API/collab processes. Event routing учитывает current permission; rooms определяются сервером. Presence, typing и cursors временные, имеют TTL и throttle. Presence не превращается в персональные данные для всех сотрудников.

## Документы

Hocuspocus/Yjs обслуживает только content. Doc ID, parent, ACL, owner и version policy — обычные commands. Каждый update имеет schema version; durable append в PG выполняется **до application-level подтверждения сохранения**. Stock provider sync acknowledgement не считать durable save без нашего persistence protocol. Если процесс умер после сохранения до ack, клиент повторяет update; merge идемпотентен.

Compaction формирует snapshot at seq N, затем хранит updates N+1…; удаление old updates только после durable snapshot/checksum и проверенного restore. Поздний клиент со старой state vector проходит resync. Schema upgrades расширяются совместимо; неизвестные blocks не молча удаляются. Document restore — новый snapshot/update, а не уничтожение истории.

Revocation меняет permission version, закрывает соединения и проверяется при дальнейшем update. Offline user edits после отзыва не публикуются автоматически: предложение черновика отдельно, владелец решает в разрешённом scope. Записи в локальном browser storage очищаются при logout по corporate policy.

## Обязательный корпус

Параллельная вставка/удаление одного участка, разрыв/повтор websocket, рестарт до/после durable append, stale tab, смена schema, snapshot compaction, revoke во время edits, 50 editors одной страницы и 100 documents. Проверка — одинаковый итог content и отсутствие потерянных acknowledged updates, а не только движущиеся курсоры.
