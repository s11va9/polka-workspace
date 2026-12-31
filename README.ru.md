<p align="center">
  <a href="README.md">English</a> &nbsp;·&nbsp; <strong>Русский</strong> &nbsp;·&nbsp; <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="docs/brand/polka.jpg" width="100%" alt="Полка с канбан-доской, календарём сроков и связанными задачами на диаграмме Ганта">
</p>

<h1 align="center">Полка · Планировщик для команды</h1>

<p align="center">Перенесите срок в календаре, и новая дата появится на доске, в списке и на диаграмме Ганта.<br>Вся команда работает с одной карточкой на вашем сервере.</p>

<p align="center">
  <a href="CHANGELOG.md"><img src="docs/brand/release.svg" height="28" alt="v0.1.0-beta.1"></a>
  <a href="#demo"><img src="docs/brand/compose.svg" height="28" alt="Docker Compose"></a>
  <a href="#tour"><img src="docs/brand/interface.svg" height="28" alt="Английский, русский и упрощённый китайский"></a>
  <a href="LICENSE"><img src="docs/brand/license.ru.svg" height="28" alt="Лицензия для внутреннего использования"></a>
</p>

<p align="center">
  <a href="https://github.com/s11va9/polka-workspace/stargazers"><img src="https://img.shields.io/github/stars/s11va9/polka-workspace?style=for-the-badge&amp;logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZD0ibTEyIDIgMy4xIDYuNCA3IDEtNS4xIDUgMS4yIDctNi4yLTMuMy02LjIgMy4zIDEuMi03LTUuMS01IDctMVoiIGZpbGw9IiNmZmRhODYiLz48L3N2Zz4%3D&amp;label=%D0%97%D0%B2%D1%91%D0%B7%D0%B4%D1%8B&amp;labelColor=25383d&amp;color=83591f" height="28" alt="Звёзды · GitHub"></a>
  <a href="https://github.com/s11va9/polka-workspace/releases"><img src="https://img.shields.io/badge/dynamic/xml?url=https%3A%2F%2Fimg.shields.io%2Fgithub%2Fdownloads%2Fs11va9%2Fpolka-workspace%2Fpolka-source.tar.gz.svg%3FdisplayAssetName%3Dfalse%26label%3Dx&amp;query=concat%28substring%28%270%27%2C1%2Cnumber%28%2F%2A%2F%40aria-label%3D%27x%3A+no+releases+found%27%29%29%2Csubstring-after%28%2F%2A%5Bnot%28%40aria-label%3D%27x%3A+no+releases+found%27%29%5D%2F%40aria-label%2C%27x%3A+%27%29%29&amp;label=%D0%A1%D0%BA%D0%B0%D1%87%D0%B8%D0%B2%D0%B0%D0%BD%D0%B8%D1%8F&amp;labelColor=25383d&amp;color=176353&amp;style=for-the-badge&amp;logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZD0iTTEyIDN2MTJtLTUtNSA1IDUgNS01TTQgMTZ2NGgxNnYtNCIgc3Ryb2tlPSIjOWZlNmM4IiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS13aWR0aD0iMi4zIiBmaWxsPSJub25lIi8%2BPC9zdmc%2B" height="28" alt="Скачивания · polka-source.tar.gz"></a>
</p>

<p align="center">
  <a href="#demo"><strong>Запустить&nbsp;демо</strong></a> &nbsp;&nbsp; <a href="docs/guides/pulse.ru.md">Скриншоты</a> &nbsp;&nbsp; <a href="docs/guides/server.ru.md">Установка</a> &nbsp;&nbsp; <a href="docs/guides/index.ru.md">Документация</a> &nbsp;&nbsp; <a href="CHANGELOG.md">Что&nbsp;нового</a>
</p>

> **Бета 1 · Для пилота внутри компании**  
> Попробуйте общий проект под двумя учётными записями или разверните чистую установку. Полка выберет первый поддерживаемый язык браузера. Если совпадений нет, включится английский. В разделе **Мой профиль → Язык интерфейса** можно выбрать русский, английский или упрощённый китайский для всех устройств. Чтобы вернуть автоматический выбор, нажмите **Как в браузере**.

<a name="demo"></a>

## Запустить демо

Распакуйте исходники в отдельную папку на компьютере с Linux. Понадобятся Docker Engine, плагин Compose и доступ к системному сокету Docker. При первой сборке нужен интернет. Выполните команду из корня проекта.

```sh
POLKA_DEMO_LANGUAGE=ru sh scripts/dev/bootstrap.sh
```

Язык примеров выбирается при первом запуске. При повторном запуске названия и задачи сохраняются. Язык интерфейса можно менять независимо от них.

Откройте [localhost:4173](http://localhost:4173) и войдите под логином **`alice`**. Пароль хранится в строке `POLKA_DEMO_PASSWORD` локального файла `.env`. Не пересылайте его. У демонстрационных аккаунтов общий пароль, поэтому оставьте демо на своём компьютере.

<details>
<summary><strong>Как проверить окружение, посмотреть состояние сервисов и остановить демо</strong></summary>

```sh
# Проверить окружение без запуска сервисов
sh scripts/dev/bootstrap.sh --check

# Проверить состояние сервисов
sh scripts/compose.sh ps

# Остановить демо с сохранением данных
sh scripts/compose.sh stop
```

Чтобы продолжить, выполните команду запуска ещё раз. Если не получается войти, проверьте адрес `http://localhost:4173`. Перед установкой для коллег прочитайте [руководство администратора](docs/guides/server.ru.md).

</details>

<a name="tour"></a>

## Передайте задачу коллеге

1. Откройте проект **Запуск ПОЛКИ** и задачу **Проверить совместную работу**. Назначьте исполнителем **Бориса** и поставьте срок на завтра.
2. В другом профиле браузера войдите под логином **`bob`** с тем же паролем. В разделе **Моя работа** нажмите **Показать на доске**. Полка подсветит нужную карточку.
3. Откройте **Календарь** и выберите завтрашнюю дату. Перенесите срок на другой день. Вернитесь в карточку под именем Алисы и проверьте новую дату.

| Что нужно сделать | Где это найти |
| --- | --- |
| Собрать свои задачи из разных проектов | **Моя работа** |
| Перенести карточку или найти задачу по номеру | **Доска** или **Список** |
| Посмотреть дедлайны и связи между задачами | **Календарь** или **Гантт** |
| Сравнить оценку с затраченным временем | **Время** |
| Вместе отредактировать заметки проекта | **Документы** |

## Запустить пилот в компании

Используйте **отдельную чистую установку**. Серверный профиль настраивает HTTPS и Keycloak без демонстрационных аккаунтов. Создайте первого администратора и проверьте права второго сотрудника. Перед переносом рабочих данных проверьте почту, сканирование вложений и восстановление из копии, которая хранится вне сервера.

[Как устроена Полка](docs/guides/index.ru.md) · [Установка на сервер](docs/guides/server.ru.md) · [Active Directory](docs/guides/directory.ru.md) · [Почта, копии и обновления](docs/guides/operations.ru.md)

## Лицензия и обратная связь

**Личное и внутреннее корпоративное использование бесплатны.** Можно изменять Полку для собственных нужд и вести в ней рабочие проекты коммерческой компании. По [условиям лицензии для внутреннего использования (версия 1.0)](LICENSE) право монетизации остаётся у правообладателя. Продажа доработанных версий, размещение Полки как сервиса, распространение продукта и платные услуги по Полке требуют отдельного письменного разрешения. У сторонних компонентов [свои условия](THIRD_PARTY_NOTICES.md).

[Предложить улучшение](CONTRIBUTING.md) · [Конфиденциально сообщить о проблеме безопасности](SECURITY.md) · [Собрать архив](docs/runbooks/source-release.md)

**Соавтор проекта** · [Codex](https://openai.com/codex/), ИИ-агент OpenAI, участвовал в разработке, тестировании и подготовке документации.
