# Інструменти webengine

Одинадцять інструментів над однією живою сесією браузера. Вони доступні двома способами з однаковими
назвами, входами та JSON:

- `webengine-mcp` — stdio MCP-сервер, ідентифікатор сервера `webengine`.
- `wetools <інструмент> '<json>'` — ті самі інструменти як CLI для агентів без MCP.

Нічого з цього не змінює сценарій. Інструменти збирають, завантажують, запускають і **читають**; файли
редагуєте ви власними засобами. Цикл такий: редагуємо файли сценарію, `scenario_build` (чи компілюється?),
`scenario_open`, `wait_frames`, потім `scene_tree` / `inspect` / `logs` / `screenshot` / `memory`.

Перш ніж писати сценарій, прочитайте `WebEngineTS/docs/ai/scenario-guide.md` (структура тек, правила,
приклад, що запускається) і `llms-full.txt` (API); для окремих символів є `api_lookup`.

## Налаштування

Потрібні збірка рушія в `engine/` (`npm run release:local` у WebEngineTS), Playwright і Edge (див.
`README.uk.md`), а для *тек* сценаріїв — ScenarioCreator (`WETOOLS_SCENARIO_CREATOR`). `api_lookup` читає
`WebEngineTS/docs/ai/api.json` (його створює `npm run docs:ai`; інше місце задає `WETOOLS_API_JSON`).

Конфігурація MCP-клієнта (`.mcp.json` у корені для Claude Code; шаблон — `.mcp.example.json`):

```json
{ "mcpServers": { "webengine": { "command": "node", "args": ["WebEngineTS-Agent/bin/webengine-mcp.mjs"], "env": {} } } }
```

- Claude Code: `.mcp.json` вище або `claude --mcp-config <файл>`.
- opencode: `opencode mcp add webengine -- node <шлях>/WebEngineTS-Agent/bin/webengine-mcp.mjs` у проєкті
  (записує `opencode.json`: `mcp.servers.webengine = { type: "local", command: [...], environment: {...} }`).
  opencode показує моделі інструменти як `tools.webengine.<інструмент>(args)`.
- Codex, Gemini CLI: зареєструйте stdio-сервер тією самою командою або користуйтеся `wetools`.

Параметри сервера: `--root <тека>` (можна повторювати), `--timeout ms` (типово 60000, ліміт кожного очікування).

## Куди може вказувати `src`

`src` (і лише він) вказує, що завантажити: **теку сценарію** (містить `scripts/`), **`.zip`**, зібраний
ScenarioCreator, або **URL `http(s)`** на ZIP. Шляхи мають вести **всередину дозволеного кореня**: `--root`
(повторюваний), інакше `WETOOLS_ROOTS`, інакше тека, що містить цей репозиторій. Відносний `src`
починається з першого кореня. Усе інше — вихід через `..`, абсолютні шляхи деінде, символічні посилання чи
junction назовні, інші схеми URL, файли не `.zip` — відхиляється з `bad-input`. Шлях усередині кореня, якого
не існує, дає `not-found`. URL з `http(s)` може вказувати на localhost і внутрішні хости: адреси не
фільтруються.

## Результати й помилки

Кожен виклик відповідає одним JSON-текстом. Успіх — це JSON інструмента. Збій — це помилка інструмента MCP
(`isError: true`; `wetools` завершується з кодом 1), чий JSON має вигляд `{"code": "...", "message": "..."}`:

| code | значення |
|---|---|
| `no-session` | інструмент сесії викликано до `scenario_open` (або після `session_close`) |
| `session-lost` | браузер зник; викличте `scenario_open`, щоб почати знову |
| `bad-input` | аргументи не пройшли перевірку або `src` поза дозволеними коренями; повідомлення каже, що саме |
| `not-found` | немає такого шляху всередині кореня, немає такого id об'єкта або відсутній `api.json` |
| `timeout` | завантаження, очікування кадрів чи читання перевищили `--timeout` (сесія лишається відкритою, тож `logs` працює) |
| `launch-failed` | немає браузера, збірки рушія, Playwright чи ScenarioCreator; повідомлення каже, що встановити |

Невідомі аргументи відхиляються (`bad-input`). Помилка в самих інструментах з'являється як `internal` зі
стеком. Зламаний сценарій — це **дані, а не помилка**: дивіться `status` у `scenario_open`/`scenario_run`.

## Інструменти

Одна сесія на процес сервера: `scenario_open` і `scenario_run` замінюють її. Виклики виконуються по одному.

### `scenario_build {src}`
Пакує теку (або перевіряє ZIP/URL) без запуску. Корисно, щоб швидко побачити помилки TypeScript.
Повертає `{status:"ok", kind:"folder"|"zip"|"url", bytes, entries, scripts:[...], manifest:{id,name,version,entryPoint}}`
або `{status:"build-failed", message}` з виводом компілятора.

### `scenario_open {src, gpu?}`
Завантажує сценарій у живу сесію (при першому виклику запускає браузер). `gpu: true` вмикає справжній GPU у
видимому вікні (типово — програмний рендеринг без вікна, повільніший на кадр).
Повертає `{status:"open", name, source, scripts, loadMs, timings}` або
`{status:"load-failed", code:"load-error"|"no-manifest", message, stack?}`, якщо сценарій видав виняток під час
завантаження (сесія лишається відкритою: читайте `logs`). Завантаження, що ніколи не завершується, — це
помилка `timeout`.

### `scenario_run {src, frames?, shots?, detail?}`
Одноразово: відкриває, виконує `frames` кадрів (1-1000, типово 60), повертає звіт; сесія після цього лишається
відкритою. `shots` — індекси кадрів (0 — перший, менше за `frames`, не більше 8); кожен повертається і як
зображення.
Звіт: `{tool, version, status:"ok"|"error"|"timeout", build, timings, logs, errors, tree, memory, shots}`.
Типовий `detail: "compact"` скорочує звіт (Kepler, 30 кадрів: 80 КБ → 9 КБ): стек лише в `error`/`exception`,
однакові записи підряд згорнуті з `count`, останні 200 записів (`logsTruncated`), дерево — 2 рівні, до 8 дітей
(`truncatedChildren`). `detail: "full"` повертає повний звіт; `errors` не скорочується ніколи.
`status` дорівнює `error`, якщо сценарій кинув виняток або записав будь-який `error`/`exception` (див.
`errors`), і `timeout`, якщо він так і не завантажився чи не намалював кадр. **Сценарій чистий, коли `status`
дорівнює `ok`.** `shots` містить шляхи до тимчасових PNG.

### `scene_tree {depth?, limit?, cursor?}`
Пласкі рядки в порядку обходу вглиб: `{total, offset, count, nextCursor?, truncated?, rows:[{id, depth, name, active, components, children, truncated?, error?}]}`.
`id` — шлях в ієрархії (`Root/Child[2]`; `[n]` розрізняє однакові імена); передайте його в `inspect`.
`limit` — рядків на сторінку (1-1000, типово 200); поверніть `nextCursor` як `cursor`. `depth` обрізає дерево
(рядки на зрізі мають `truncated: true`). `truncated` у результаті означає, що сам рушій зупинився на ліміті
вузлів. Сцена читається наново на кожній сторінці, тож поки сценарій працює, вона може зсунутися між сторінками.

### `inspect {id}`
Серіалізований вигляд об'єкта: ім'я, стан активності, transform, компоненти та їхні поля. Невідомий id —
`not-found`.

### `logs {sinceSeq?, limit?}`
`{entries:[{seq, frame, time, level, message, stack?}], nextSeq, dropped}`: вивід консолі та необроблені
винятки, які видав сценарій (`Debug.log/warn/error`, `console.*`). Передайте останній `nextSeq` як `sinceSeq`,
щоб прочитати лише нові записи. `dropped` рахує записи, що випали з кільцевого буфера.

### `screenshot {type?}`
Сторінка як блок-зображення (`"png"` типово або `"jpeg"`) плюс `{type, mimeType, bytes}`.
`wetools` зберігає файл у `--out` (типово `./out`) і друкує шлях у stderr (у `batch` — у `images`).

### `memory {}`
Звіт рушія про пам'ять (об'єкти, текстури, геометрія, лічильники рендерера, формати текстур).

### `wait_frames {n}`
Пропускає `n` (1-600) кадрів рушія. Повертає `{waited:n}`. Викликайте після `scenario_open` (щоб відпрацював
`update`) і між зміною та наступним читанням. Програмний рендеринг повільний на важких сценах; тримайте `n`
малим.

### `api_lookup {query, limit?}`
Шукає в довіднику API рушія. Усі слова мають збігатися з іменем, шляхом або описом символу; точні збіги та
збіги за префіксом імені йдуть першими. Повертає `{query, total, results:[{name, kind, path, signature?, summary}]}`;
`limit` — 1-50 (типово 10). **Відсутність збігів — це `results: []`, а не помилка.**

### `session_close {}`
Закриває браузер і звільняє його файли. Повертає `{closed:true}` (`false` після втраченої сесії);
`no-session`, якщо нічого не відкрито.

## `wetools`

```
wetools <інструмент> ['<json-аргументи>' | -] [--root тека]... [--timeout ms] [--out тека]
wetools batch [параметри]      по одному JSON-об'єкту {"tool","args"} на рядок stdin, по одному JSON-рядку у відповідь
wetools --list
```

Друкує рівно той JSON, що повертає інструмент MCP. Код виходу 0 — успіх, 1 — помилка інструмента, 2 —
помилка використання. **Кожен виклик `wetools <інструмент>` — окремий процес**, тому між двома викликами сесії
немає: `scene_tree` після окремого `scenario_open` відповість `no-session`. Користуйтеся `batch`, який тримає
одну сесію на всі свої рядки:

```
printf '%s\n' '{"tool":"scenario_open","args":{"src":"Scenarios/Kepler"}}' \
              '{"tool":"scene_tree","args":{"limit":5}}' \
              '{"tool":"session_close","args":{}}' | wetools batch --root ../ScenarioCreator
```

Кожен рядок виводу — `{"tool", "isError", "result", "images"?}`. `scenario_build`, `scenario_run` та
`api_lookup` не потребують сесії й працюють як одиночні виклики.

## Як читати результат

- Сценарій не з'являється або `status` не `ok`: прочитайте `errors` (scenario_run) чи `logs`, потім виправте
  файл у місці зі `stack`; скарги компілятора TypeScript приходять від `scenario_build`.
- Порожній чи чорний знімок: немає `Camera` з тегом `MainCamera` або перед нею нічого немає; перевірте
  об'єкт через `scene_tree` і `inspect` (`active` та компоненти).
- Поведінка в часі: `wait_frames`, потім знову `inspect` і порівняйте.
