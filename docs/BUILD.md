# Гайд зі збирання та розгортання

Для викладача, який розгортає платформу. Усі команди виконуються з теки `virtual-lab/`,
якщо не сказано інакше. Повніша інструкція (LTI, оновлення, самоперевірка) —
[virtual-lab/docs/self-host.md](../virtual-lab/docs/self-host.md).

## Вимоги

- Docker Engine 24+ з Compose v2 (`docker compose`, не `docker-compose`)
- 2 ГБ RAM (4 ГБ рекомендовано для збирання Angular), близько 5 ГБ диска
- Вільний порт для сайту (за замовчуванням 8044)
- Інтернет потрібен лише на час збирання: npm-пакети та базові образи

Node.js на сервері не потрібен (лише 22+ для `npm run selfhost-check`).

## Підготовка сервера

Встановіть Docker Engine та Compose v2 і перевірте: `docker --version`, `docker compose version`.
Відкрийте в мережевому екрані порт сайту (8044, або 80/443 за вашою схемою).

## Клонування

```bash
git clone https://github.com/HuGoxDP/webengine-virtual-lab.git
cd webengine-virtual-lab/virtual-lab
```

Потрібен весь репозиторій: образ frontend збирає рушій із теки `WebEngineTS/`.

## Налаштування `.env`

```bash
cp .env.example .env
openssl rand -hex 32   # вставте як DB_PASSWORD
openssl rand -hex 32   # вставте як ADMIN_TOKEN
```

Значення `change-me-before-deploying` мають бути замінені. Файл `.env` не комітьте.

| Змінна | Обов'язкова | Значення |
|---|---|---|
| `DB_PASSWORD` | так | Пароль PostgreSQL |
| `ADMIN_TOKEN` | так (інакше немає початкового модератора) | Токен модератора; бажано 32+ символи |
| `FRONTEND_PORT` | ні | Порт сайту, 8044 |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `API_PORT` | ні | Параметри бази й API; шаблонні значення підходять |
| `BACKUP_DIR` | ні | Каталог хоста для нічних бекапів (`./backup/out`) |
| `REQUIRE_HTTPS` | ні | Токени лише через HTTPS (у https-оверлеї вмикається сам) |
| `TELEMETRY_RATE_LIMIT` | ні | Ліміт телеметрії за 15 хв (300) |
| `LTI_PUBLIC_URL`, `LTI_REGISTRATION_SECRET`, `LTI_TOOL_PRIVATE_KEY`, `LTI_FRAME_ANCESTORS`, `LTI_SESSION_TTL_SECONDS`, `LTI_RATE_LIMIT` | ні | Інтеграція з Moodle (LTI 1.3), потрібен HTTPS; поки `LTI_PUBLIC_URL` порожній, LTI вимкнено |
| `TRUST_PROXY` | ні | Скільки проксі стоїть перед API (1) |
| `AUTHOR_UPLOADS_PER_HOUR`, `AUTHOR_PREVIEWS_PER_HOUR`, `AUTH_FAILURES_PER_WINDOW`, `MAX_ENTRY_BYTES`, `MAX_ARCHIVE_ENTRIES` | ні | Ліміти завантаження та входу |

Опис кожної змінної — у коментарях `virtual-lab/.env.example`.

## Збирання та запуск

```bash
docker compose up -d --build
```

Перша збірка триває кілька хвилин: образ frontend спершу компілює рушій із `WebEngineTS/`,
потім Angular.

## Перевірка

```bash
curl http://localhost:8044/api/health
```

Очікується `{"status":"ok","db":"connected",...}`. Відкрийте `http://localhost:8044` у браузері.

## Наповнення каталогу

На свіжій установці каталог порожній. Засіяти його:

```bash
docker compose --profile seed run --rm seed
```

Команда збирає релізні ZIP із `ScenarioCreator/` і публікує їх через адмін-API з вашим
`ADMIN_TOKEN`. Перевірено: 10 сценаріїв. Повторний запуск безпечний (оновлює й прибирає дублі).
За потреби задайте `PUBLISH_BASE_URL`.

## Редактор сценаріїв

```bash
docker compose -f docker-compose.yml -f docker-compose.editor.yml up -d --build
```

Редактор доступний за адресою `/editor/`. Щоб не повторювати `-f` у кожній команді,
задайте `COMPOSE_FILE` у `.env` (див. self-host.md; на Windows роздільник `;`).

## HTTPS і власний сертифікат

```bash
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
curl -k https://127.0.0.1:8443/api/health
```

За замовчуванням оверлей використовує самопідписаний сертифікат на порту 8443. Для продакшену
змонтуйте свій сертифікат каталогом у `/etc/nginx/tls/` (файли `cert.pem` і `key.pem`) додатковим
оверлеєм. Приклад і поновлення сертифіката — розділ «HTTPS» у
[self-host.md](../virtual-lab/docs/self-host.md). LTI з Moodle вимагає публічно довіреного
сертифіката на порту 443.

## Оновлення

```bash
git pull
docker compose up -d --build
```

(з тими самими `-f`, що й при запуску). Дані лежать у томах Docker і зберігаються. Перед
оновленням бажано зробити бекап. Порядок дій і що робити при невдачі — розділ «Оновлення»
в self-host.md.

## Резервні копії

Сервіс `backup` щоночі створює копію в `BACKUP_DIR`. Відновлення та перевірка:
[virtual-lab/docs/backup-restore.md](../virtual-lab/docs/backup-restore.md).

## Зупинка та скидання

```bash
docker compose stop        # зупинити, дані лишаються
docker compose down        # прибрати контейнери, томи лишаються
docker compose down -v     # ПОВНЕ скидання
```

Увага: `down -v` видаляє базу даних і архіви сценаріїв безповоротно. Спершу зробіть бекап.

## Що потрапляє в образи і чому

- Багатоетапне збирання (multi-stage): компілятори та вихідники не лишаються у фінальному образі.
- Для кожного Dockerfile є `.dockerignore` у режимі «дозволеного списку»: у збирання потрапляють
  лише потрібні джерела, без тестів, specs, e2e, документації та `node_modules`.
- Базові образи закріплені на точних версіях: `node:20.20.2-alpine3.23`, `nginx:1.31.8-alpine`,
  `postgres:16.15-alpine`, `alpine:3.20.8` — збірка відтворювана.
- Бекенд ставить `npm install --omit=dev` (без dev-залежностей) і працює не від root.
- Перевірено: тестових файлів в образах немає.

Розміри: frontend 101 МБ, editor 103 МБ, backend 209 МБ, backup 98 МБ, seed 247 МБ
(seed запускається лише на вимогу).

## Усунення несправностей

- **Порт зайнятий.** Змініть `FRONTEND_PORT` у `.env` і перезапустіть `docker compose up -d`.
- **Збирання Angular падає або зависає (мало пам'яті).** Дайте Docker 4 ГБ RAM або додайте swap.
- **Немає інтернету до npm чи образів.** Збирання потребує доступу до npm-реєстру та Docker Hub;
  перевірте проксі/мережу сервера.
- **`/api/health` не відповідає або `db` не `connected`.** Подивіться `docker compose logs backend`
  (і `docker compose logs database`); найчастіше це невірний `.env`.
- **Каталог порожній.** Це нормально для нової установки: виконайте команду seed.
- **Самоперевірка чистого клону:** `npm run selfhost-check -- --lock <dir>` у `virtual-lab/` (Node 22+).
