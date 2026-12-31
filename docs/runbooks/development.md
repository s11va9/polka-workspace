# Локальная разработка ПОЛКИ

Запускайте команды из корня проекта. Профиль разработки содержит демонстрационные данные. Для отдельной установки используйте [серверный профиль](server-install.md).

## Системный Docker

Проверьте доступ к системному Docker по пути `/var/run/docker.sock`. При изменении групп пользователя может понадобиться повторный вход в систему.

```bash
docker info
docker ps
```

Обёртка [docker.sh](../../scripts/docker.sh) работает с системным сокетом Docker. Уберите из окружения `DOCKER_HOST`, если он указывает на другой демон.

Подсеть контейнеров задаёт `POLKA_DEV_SUBNET`. По умолчанию используется `172.29.10.0/24`. При пересечении с локальной маршрутизацией выберите свободную подсеть. Для изменения понадобится пересоздание сети с сохранением томов. Проверки используют отдельную сеть.

## Первый запуск

```bash
# Выполняйте команды в корне исходников
sh scripts/dev/bootstrap.sh
sh scripts/compose.sh ps
```

Bootstrap сохраняет существующую `.env`; впервые генерирует случайные пароли и OIDC fixtures без печати значений. Секреты исключены из Git и Docker build context. Временный импортируемый realm содержит dev-пароли в `.local/keycloak/realm.json`; этот файл также исключён из Git. `.env` имеет права 0600. OIDC password grant используется только тестами dev realm. Браузер входит через authorization code + PKCE, bearer не передаётся в query string.

Открыть `http://localhost:4173` (использовать именно localhost для согласованных redirect URI/CORS). Keycloak: `http://localhost:8180`; API: `http://localhost:3000`; collab: `ws://localhost:1234`; MinIO S3: `http://localhost:8333`. Все published ports привязаны к 127.0.0.1. PostgreSQL не публикуется на хост.

При первом запуске задайте `POLKA_DEMO_LANGUAGE=ru sh scripts/dev/bootstrap.sh` для русских примеров. Поддерживаются `en` (по умолчанию для нового демо), `ru` и `zh-CN`. Участники `alice` и `bob` имеют доступ к общему проекту «Запуск ПОЛКИ», «Polka launch» или «波尔卡上线». Участник `eve` видит только закрытый проект. Их пароль — локальная переменная `POLKA_DEMO_PASSWORD` из `.env`. Не пересылайте `.env` или realm в обращения и комментарии. Повторный запуск сохраняет старые названия и данные.

Сессия входа действует до 12 часов с момента входа, в том числе при простое. SSO/client idle и max заданы по 43200 секунд; access token живёт 10 минут и обновляется автоматически. Чтобы применить только длительность сессий к существующему локальному realm без перезапуска сервисов:

```bash
python3 infra/lan/sync_realm.py infra/keycloak/realm.template.json "https://${POLKA_LAN_HOST:?задайте IPv4 стенда}" .env --sessions-only
```

Для другого порта локального Keycloak задайте `KC_URL=http://127.0.0.1:<порт>`. Обычный LAN/server `up.sh` также применяет эти настройки. Для полного нового срока войдите заново: уже выданный refresh token сохраняет прежний срок.

## LAN HTTPS и локальная почта

При первом запуске задайте IPv4 сетевого интерфейса. Замените демонстрационный адрес в примере на адрес своей машины.

```bash
export POLKA_LAN_HOST=192.0.2.10
sh infra/lan/up.sh
```

Перейдите по выведенному скриптом HTTPS-адресу. Для просмотра макета добавьте к адресу `/concept`. Caddy использует локальный CA; публичный корневой сертификат экспортируется в `.local/lan/polka-lan-root.crt`. На клиентских устройствах доверие к этому CA настраивается явно; private key CA остаётся только в Docker volume. Не отключать проверку сертификата в рабочих браузерах. В профиле LAN консоль администрирования Keycloak доступна клиентам локальной сети. Используйте этот профиль только в доверенной тестовой сети. Для внешнего сервера предусмотрен отдельный серверный профиль.

`up.sh` согласует issuer, CORS, runtime HTTPS/WSS URL и redirect URI. После изменения кода сначала `sh scripts/compose.sh build api`, затем именно `sh infra/lan/up.sh`, чтобы сохранить LAN override. Один только base `compose up` вернёт localhost runtime URLs и оставит proxy/mail вне описания; это не способ обновления LAN-стенда.

До выбора корпоративного SMTP вся почта dev/check остаётся в Mailpit. Dev inbox — [http://127.0.0.1:8025](http://127.0.0.1:8025), доступен только на этой машине. SMTP_PORT=1025 внутри сети, наружу SMTP не опубликован. Письма содержат tokens/ссылки: не открывать ящик коллегам через LAN proxy. Realm SMTP уже настроен; invitation code использует только `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`. В integration читать синтетические письма через `waitForMail()` (`tests/mail.ts`, `MAIL_API_URL`), с уникальным получателем/subject. Mailpit подтверждает доставку, но не добавляет email OTP authenticator.

Для staging используйте отдельные проект Compose, подсеть, тома, realm, базу, адрес и секреты. Изоляцию можно проверить по фактической конфигурации контейнеров.

## Проверки

```bash
sh scripts/test/check.sh
sh scripts/test/check.sh --e2e
```

Runner запускает отдельный disposable Compose-проект `polka-check`, создаёт свои volumes/секреты/realm без published ports. Выполняет format, contracts, lint/boundaries, strict types, unit, PostgreSQL/Keycloak/pg-boss/CRDT/MinIO, recovery prepare → restart collab → verify; `--e2e` добавляет Chromium. Runner атомарно создаёт свою сеть на первой доступной 172.29.N.0/24 (N от 20 до 250); Compose подключается к ней как к external. По завершении удаляются только тестовый проект и его сеть. Проверки не запускаются против `polka-dev` и не останавливают сайт. `recovery.sh` теперь вызывает этот же runner.

Для отдельного параллельного прогона задать уникальное имя `POLKA_CHECK_PROJECT=polka-check-<name>`; использовать только нижний регистр, цифры и `-`, без разделителей пути. Не запускать два процесса с одинаковым именем проекта. Для коротких сессий:

```bash
POLKA_CHECK_TOKEN_LIFESPAN=60 POLKA_SHORT_TOKEN_TEST=1 sh scripts/test/check.sh --e2e
```

Это меняет только одноразовый realm. CI использует такой сценарий; `POLKA_RUNTIME_HOST_TEST=1` включать лишь с согласованным hostname/TLS конфигом.

`POLKA_CHECK_KEEP=1` оставляет стенд для диагностики. Для удаления оставленного проекта использовать его точное имя и конфигурацию (пример для default):

```bash
sh scripts/docker.sh compose -p polka-check --env-file .local/check/polka-check/.env -f infra/compose/compose.yml -f infra/compose/compose.check.yml down -v --remove-orphans
sh scripts/docker.sh network rm polka-check_default
```

Браузерный контейнер маршрутизирует loopback внутри своего namespace; Docker socket внутрь не монтируется. Screenshots/trace/results могут содержать введённые данные — извлекать только нужные синтетические evidence. Тестовая сеть/образы требуют доступного Docker; холодная сборка Chromium может потребовать загрузки из сети.

## Публичная runtime-конфигурация web

Web-контейнер читает только эти значения из environment и отдаёт `/polka-config.json` с `Cache-Control: no-store`. Секреты backend в JSON не включаются; конфигурация проходит строгую проверку URL. Браузер загружает её до инициализации OIDC.

| Переменная | Dev default |
|---|---|
| `POLKA_PUBLIC_API_URL` | `http://localhost:3000` |
| `POLKA_PUBLIC_EVENTS_URL` | `ws://localhost:3000/api/v1/events` |
| `POLKA_PUBLIC_COLLAB_URL` | `ws://localhost:1234` |
| `POLKA_PUBLIC_OIDC_AUTHORITY` | `http://localhost:8180/realms/polka-dev` |
| `POLKA_PUBLIC_OIDC_CLIENT_ID` | `polka-web` |

При изменении переменных пересоздать web-контейнер с тем же образом. Для нового origin также согласовать CORS/`WEB_ORIGIN`, issuer, redirect URI и web origins OIDC-клиента, reverse proxy/TLS. Настройка одних web URL не настраивает Keycloak или прокси. Адреса callback/logout берутся из текущего `location.origin`. HTTPS/WSS на `*.polka.test` проверены в Chromium без пересборки приложения; полноценный staging deployment ещё не принят.

Для извлечения screenshots запускать e2e с отдельным именем без `--rm`, затем `docker cp <container>:/workspace/.local/evidence/. .local/evidence/` и удалить только этот завершённый контейнер. Screenshots/trace/results не включать в Git, если они могут содержать секреты или реальные данные.

## Изменения кода и данные

Для watch режима добавить `-f infra/compose/compose.dev.yml` к base Compose. Bind-mounted процессы запускаются под `POLKA_DEV_UID:POLKA_DEV_GID` (default `1000:1000`), а не root хоста. Перед watch запуском задать `POLKA_DEV_UID` через `id -u`, `POLKA_DEV_GID` через `id -g`. Зависимости в host checkout должны принадлежать этому пользователю; не исправлять это запуском watch как root. Основной immutable образ запускается как `node`.

После правок пересобрать и поднять dev-сайт, сохранив volumes:

```bash
sh scripts/compose.sh build api
sh scripts/compose.sh up -d --wait api worker collab web keycloak
sh scripts/compose.sh up -d clamav
```

В ходе работы оставлять dev-сайт доступным пользователю. Остановка/удаление одноразового check-проекта не останавливает dev. После обновления проверять web, `/polka-config.json` и API ready; не выдавать старый образ за текущую сборку.

Миграции выполняются отдельным сервисом `migrate` под advisory lock; checksum запрещает менять применённый SQL. `seed` разрешён только в development/test. Имена volumes: `polka-dev_postgres_data`, `polka-dev_minio_data`, `polka-dev_keycloak_data`, в data root выбранного daemon.

`sh scripts/compose.sh down` останавливает стенд с сохранением volumes. `down -v` удаляет данные — не использовать как обычную остановку. Переключение Git branch или rebuild не откатывает БД; до production нужны совместимые миграции и проверенный backup/restore (S20).

Утилиты в `tools/qa/` и генератор демонстрационного проекта в `tools/demo/` получают адрес из `POLKA_QA_ORIGIN`. Для локального запуска подойдёт `http://localhost:4173`. Укажите адрес без пути, учётных данных и параметров запроса. Для другого окружения сначала убедитесь, что оно предназначено для тестирования.

## Текущий кандидат и ограничения

При обновлении через `sh infra/lan/up.sh` адрес читается из `.local/lan/host`. После смены сети задайте новый `POLKA_LAN_HOST`. Сертификат центра сертификации экспортируется в `.local/lan/polka-lan-root.crt`. HTTPS, API, OIDC и S3 используют один origin.

Подробнее о работе с [файлами](files.md) и [мониторинге](monitoring.md).

Одноузловая среда разработки не подтверждает отказоустойчивость, предельную нагрузку, внешнее резервное копирование и доставку через корпоративный SMTP. На сервере проверяйте каждый из этих сценариев отдельно.

## Фирменная страница входа

Форма логина и пароля и интерактивная картотека поставляются в образе Keycloak. Compose собирает тему `polka` и её ресурсы из исходников приложения. Обычное обновление LAN-стенда выполняет `sh infra/lan/up.sh`. Новый realm получает тему из шаблона. Для существующего realm её можно применить командой `python3 infra/keycloak/apply_theme.py .env`. Установка темы меняет оформление, имя и язык realm. Веб-клиент автоматически начинает штатный OIDC-вход и возвращает пользователя на запрошенную страницу. Keycloak принимает пароль и проводит второй фактор.


## Границы текущего MVP: шаблоны и повторы

Шаблоны задач и проектов и фоновые повторы отключены. Прежние данные сохраняются. Перед включением повторов проверьте сохранённые расписания. Шаблоны документов доступны.
