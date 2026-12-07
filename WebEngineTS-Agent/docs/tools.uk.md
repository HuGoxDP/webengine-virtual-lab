# Інструменти webengine

Тринадцять основних інструментів і додаткові групи над однією живою сесією браузера. Вони доступні двома способами з однаковими
назвами, входами та JSON:

- `webengine-mcp` — stdio MCP-сервер, ідентифікатор сервера `webengine`.
- `wetools <інструмент> '<json>'` — ті самі інструменти як CLI для агентів без MCP.

Інструменти поділено на групи. `core` увімкнено завжди; інші вказують через `--caps a,b` (або `WETOOLS_CAPS=a,b`;
прапорець сильніший):

| група | інструменти |
|---|---|
| `core` | `scenario_build`, `scenario_open`, `scenario_run`, `scene_tree`, `query`, `inspect`, `logs`, `screenshot`, `memory`, `visible`, `wait_frames`, `api_lookup`, `session_close` |
| `control` | `pause`, `resume`, `step`, `input`, `click` |
| `test` | `scenario_test` |
| `profile` | `profile` |
| `mutate` | `mutate` (змінює живу сцену; браузерний хост дозволяє запис лише з цією групою) |

Невідома назва зупиняє сервер (код 2) і перелічує чинні групи. Інструмент вимкненої групи відповідає
`not-found` з назвою прапорця і відсутній у списку інструментів.

Нічого в `core` не змінює сценарій. Інструменти збирають, завантажують, запускають і **читають**; файли
редагуєте ви власними засобами. Цикл такий: редагуємо файли сценарію, `scenario_build` (чи компілюється?),
`scenario_open`, `wait_frames`, потім `query` / `scene_tree` / `inspect` / `logs` / `screenshot` / `memory`.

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

## Ресурси й підказка (MCP)

Сервер також публікує AI-документацію лише для читання, щоб клієнтові не потрібні були шляхи до неї: `resources/list` дає
`webengine://docs/scenario-guide`, `llms` (повне API), `unity-map`, `known-issues` і `tools` (цей файл). Документи рушія
читаються з теки `api.json` (`WETOOLS_API_JSON`, типово `../WebEngineTS/docs/ai`); нечитний файл, невідоме ім'я чи будь-який
інший uri — це помилка MCP, а не збій. Підказка `write-scenario` (`prompts/get`) дає короткі настанови зі створення сценарію:
прочитати ресурси, потім цикл `scenario_build`, `scenario_run`, `scenario_test`. У `wetools` ресурсів немає.

## Куди може вказувати `src`

`src` (і лише він) вказує, що завантажити: **теку сценарію** (містить `scripts/`), **`.zip`**, зібраний
ScenarioCreator, або **URL `http(s)`** на ZIP. Шляхи мають вести **всередину дозволеного кореня**: `--root`
(повторюваний), інакше `WETOOLS_ROOTS`, інакше тека, що містить цей репозиторій. Відносний `src`
починається з першого кореня. Типовий корінь — *батьківська тека checkout, з якого запущено сервер*: коли Agent працює
з git worktree (`WebEngineTS-Agent/.claude/worktrees/<name>`), це `.../.claude/worktrees`, а не робочий простір, тож
щоб дістатися до сусідніх репозиторіїв (наприклад ScenarioCreator), задайте `--root <робочий простір>` (або `WETOOLS_ROOTS`). Усе інше — вихід через `..`, абсолютні шляхи деінде, символічні посилання чи
junction назовні, інші схеми URL, файли не `.zip` — відхиляється з `bad-input`. Шлях усередині кореня, якого
не існує, дає `not-found`. URL з `http(s)` може вказувати на localhost і внутрішні хости: адреси не
фільтруються.

## Результати й помилки

Кожен виклик відповідає одним JSON-текстом. Успіх — це JSON інструмента. Збій — це помилка інструмента MCP
(`isError: true`; `wetools` завершується з кодом 1), чий JSON має вигляд `{"code": "...", "message": "..."}`:

| code | значення |
|---|---|
| `no-session` | інструмент сесії викликано до `scenario_open`, після `session_close` або після того, як браузер закрито через 10 хвилин без викликів (`WETOOLS_IDLE_MS`); `scenario_open` починає знову |
| `session-lost` | браузер зник; викличте `scenario_open`, щоб почати знову |
| `bad-input` | аргументи не пройшли перевірку або `src` поза дозволеними коренями; повідомлення каже, що саме |
| `not-found` | немає такого шляху всередині кореня, немає такого id об'єкта, застарілий ref (повторіть `query` / `scene_tree`) або відсутній `api.json` |
| `timeout` | завантаження, очікування кадрів чи читання перевищили свій ліміт (`--timeout`; `n` кадрів отримують `timeout x max(1, n/60)`, не більше 10x). Містить `phase` (`launch`/`load`/`first-frame`/`frames`), `framesRun`, `reason`, `hint`. `reason: "too-slow"`: сесія лишається відкритою, тож `logs` працює. `reason: "stalled"`: сторінка зависла на 15 с, браузер убито, наступний виклик відповість `session-lost` |
| `launch-failed` | немає браузера, збірки рушія, Playwright чи ScenarioCreator; повідомлення каже, що встановити |
| `not-supported` | збірка рушія в сесії не має можливості мосту (`query`, `ref`, `scenario`, `time`, `input`, `click`, `visible`, `capture2`); виконайте `npm run release:local` у WebEngineTS. Також власна відмова рушія: `step`/`click` на запущеному циклі, `wait_frames` на призупиненому |

Невідомі аргументи відхиляються (`bad-input`). Помилка в самих інструментах з'являється як `internal` зі
стеком. Зламаний сценарій — це **дані, а не помилка**: дивіться `status` у `scenario_open`/`scenario_run`.

## Інструменти

Одна сесія на процес сервера: `scenario_open` і `scenario_run` замінюють її. Виклики виконуються по одному.

### `scenario_build {src}`
Пакує теку (або перевіряє ZIP/URL) без запуску. Корисно, щоб швидко побачити помилки TypeScript.
Повертає `{status:"ok", kind:"folder"|"zip"|"url", bytes, entries, scripts:[...], manifest:{id,name,version,entryPoint}}`
або `{status:"build-failed", message, diagnostics:[{file, line, col, code, message}]}`: `message` містить лише рядки
`error TS` компілятора (без стека Node), `file` — відносно теки сценарію, `code` має вигляд `TS2307`.
`scenario_open` відповідає тією ж формою `build-failed`; `scenario_run` повертає `status:"error"` з `diagnostics` у звіті.
Тека, що не змінилася з останнього build, open чи run, повторно не пакується (кеш живе в процесі сервера;
ключ — вміст файлів і `.d.ts` рушія, тож правка завжди пакує наново).

**Входи.** Кожне число й булеве значення можна надіслати рядком (`"60"`, `"true"`); перетворюється лише рядок, що
повністю є числом чи `true`/`false`, усе інше (`"30x"`, `"maybe"`) — `bad-input` з назвою поля. Відносний `src`
починається з першого дозволеного кореня (`--root`), а не з поточної теки.

### `scenario_open {src, gpu?}`
Завантажує сценарій у живу сесію (при першому виклику запускає браузер). `gpu: true` вмикає справжній GPU у
видимому вікні (типово — програмний рендеринг без вікна, повільніший на кадр).
Повертає `{status:"open", name, source, scripts, loadMs, timings}` або
`{status:"load-failed", code:"load-error"|"no-manifest", message, stack?}`, якщо сценарій видав виняток під час
завантаження (сесія лишається відкритою: читайте `logs`). Завантаження, що ніколи не завершується, — це
помилка `timeout`. Кожен `scenario_open` завантажує у свіжу сторінку, тож стан попереднього сценарію (`Time.timeScale`) не переноситься.

### `scenario_run {src, gpu?, frames?, shots?, detail?}`
Одноразово: відкриває (`gpu` як у `scenario_open`; якщо не вказано, береться налаштування відкритої сесії), виконує `frames` кадрів (1-1000, типово 60), повертає звіт; сесія після цього лишається
відкритою. `shots` — індекси кадрів (0 — перший, менше за `frames`, не більше 8); кожен повертається і як
зображення.
Звіт: `{tool, version, status:"ok"|"error"|"timeout", build, timings, logs, errors, tree, memory, shots}`.
Типовий `detail: "compact"` скорочує звіт (Kepler, 30 кадрів: 80 КБ → 9 КБ): стек лише в `error`/`exception`,
однакові записи підряд згорнуті з `count`, останні 200 записів (`logsTruncated`), дерево — 2 рівні, до 8 дітей
(`truncatedChildren`). `detail: "full"` повертає повний звіт; `errors` не скорочується ніколи.
`status` дорівнює `error`, якщо сценарій кинув виняток або записав будь-який `error`/`exception` (див.
`errors`), і `timeout`, якщо він так і не завантажився чи не намалював кадр; звіт про таймаут має ще `phase`, `framesRun`, `reason`, `hint` (див. помилку `timeout`). **Сценарій чистий, коли `status`
дорівнює `ok`.** `shots` містить шляхи до тимчасових PNG.

**Помилки зі source map.** Теку пакують із source maps, тож запис `error`/`exception` (у `errors`, `logs` і відповіді `load-failed`), чий стек доходить до скрипта сценарію, має `source: {file, line, col}` (`scripts/<File>.ts`, нумерація з 1), а кадри скриптів у `stack` теж називають файл `.ts`. ZIP чи URL без записів `.js.map` лишаються як є; пошкоджена або понад 5 МБ карта ігнорується.

### `scene_tree {depth?, limit?, cursor?, format?, file?}`
Пласкі рядки в порядку обходу вглиб: `{total, offset, count, nextCursor?, cursorReset?, truncated?, rows:[{id, ref, depth, name, active, components, children, truncated?, error?}]}`.
`id` — шлях в ієрархії (`Root/Child[2]`; `[n]` розрізняє однакові імена); `ref` (`n42`) — стабільна адреса об'єкта в цій сесії. Будь-що з них
передається в `inspect`.
`limit` — рядків на сторінку (1-1000, типово 200). Курсор — це ref: поверніть `nextCursor` (останній ref сторінки)
як `cursor`; дерево читається наново й наступна сторінка продовжується після цього об'єкта, тож додані чи видалені
деінде рядки нічого не повторюють і не пропускають. Якщо об'єкт курсора знищено, сторінка починається зверху
і повідомляє `cursorReset: true`.
`depth` обрізає дерево (рядки на зрізі мають `truncated: true`). `truncated` у результаті означає, що рушій обрізав
відповідь (зріз `depth` або його ліміт вузлів).
`format: "text"` відповідає простим текстом, приблизно втричі меншим за JSON: один рядок на об'єкт,
`- <ім'я> [<Component>, ...] [ref=nN]` (Transform пропущено), два пробіли відступу на рівень, позначки ` (inactive)` / ` (cut)`
і рядки-підсумки з `#` (`# nextCursor nN`, `# cursorReset ...`). Приклад: `{"format":"text","depth":2}`.

### `query {name?, match?, with?, without?, active?, limit?, fields?, format?, file?}`
Знаходить об'єкти без вивантаження дерева. `name` збігається як `exact` (типово), `prefix` або `contains`; `with` / `without` —
назви типів компонентів, які об'єкт має мати всі / не мати жодного; `active` порівнює власний прапорець об'єкта. Повертає
`{count, truncated?, limitCapped?, hits:[{ref, path, name, components, fields?}]}` (Transform у `components` пропущено).
`limit` типово 250 (макс. 2000); `truncated` означає, що є ще. `fields` (до 10 ключів результату `inspect`, через крапку для
вкладених, напр. `world.position`, `parent`) заповнюється одним читанням рушія на кожен збіг, тож `limit` тоді обмежено
50 (`limitCapped`). `format: "text"` дає один рядок на збіг і підсумок `# N hits`. Приклад: `{"with":["LineRenderer"],"format":"text"}`.

### `inspect {id}`
Серіалізований вигляд об'єкта: ім'я, стан активності, transform, компоненти та їхні поля, а також `ref`, `parent` (ref або null),
`activeInHierarchy` і `world` (`position`, `rotation`, `scale`). `id` — шлях в ієрархії, ref (`n42`) або `@scenario`: `{class, fields}`
запущеної поведінки сценарію (`truncated`, коли рушій обрізав). Невідомий id — `not-found`. Ref дійсний лише в сесії, що його видала:
після `scenario_open` / `session_close` або після знищення об'єкта відповідь — `not-found` з порадою повторити `query`.

### `file`
`scene_tree`, `query`, `logs` і `scenario_run` приймають `file`: повний вивід (`scene_tree` і `query`: усі рядки, якщо не задано
`limit`; у вказаному `format`) записується туди, а відповідь — `{file, summary:{bytes, ...}}`. Файл має закінчуватися на `.json`,
`.txt`, `.md`, `.log` або `.csv` і вказувати всередину дозволеного кореня (відносний — від першого). `..`, UNC, інші диски, схеми URL,
імена потоків, імена пристроїв і посилання назовні — це `bad-input`, а шлях перевіряється до початку запуску сценарію.
Відсутні теки створюються. Файл, що вже існує, **ніколи** не замінюється, якщо його не записали ці інструменти раніше в цьому процесі сервера.

### `logs {sinceSeq?, limit?, types?, filter?, includeStack?, detail?}`
`{entries:[{seq, frame, time, level, message, count?, stack?}], nextSeq, dropped, truncated?}`: вивід консолі та необроблені
винятки, які видав сценарій (`Debug.log/warn/error`, `console.*`). Передайте останній `nextSeq` як `sinceSeq`,
щоб прочитати лише нові записи. `dropped` рахує записи, що випали з кільцевого буфера.
Типово стисло: `stack` лише в `error`/`exception`, однакові записи підряд згорнуті в один з `count`.
`types` лишає тільки ці рівні (`log`, `info`, `warn`, `error`, `exception`); `filter` — повідомлення, що містять текст
(без урахування регістру); `includeStack: true` лишає всі стеки; `limit` лишає останні N після згортання (`truncated` — скільки обрізано);
`detail: "full"` повертає кожен запис як було записано, зі стеками. `file` зберігає відповідь (див. `file`).

### `screenshot {type?, camera?, object?, width?, height?}`
Сторінка як блок-зображення (`"png"` типово або `"jpeg"`) плюс `{type, mimeType, bytes}`.
З `camera` (вигляд цієї камери), `object` (кадр, обрізаний до цього об'єкта; шлях або ref) чи розміром рушій малює
малий знімок, вписаний у `width` x `height` (кожне 1-2048, типово 512; більше 2048 — `bad-input` ще до браузера), і відповідь
містить також `width`, `height`. Невідомий об'єкт чи камера — `not-found`.
`wetools` зберігає файл у `--out` (типово `./out`) і друкує шлях у stderr (у `batch` — у `images`).

### `memory {}`
Звіт рушія про пам'ять (об'єкти, текстури, геометрія, лічильники рендерера, формати текстур).

### `visible {camera?, limit?, format?}`
Об'єкти з рендерером, які бачить камера (типово головна), від найближчого: `{count, truncated?, hits:[{ref, path, rect:{x,y,w,h}, depth}]}`
з рамками в пікселях полотна; `limit` 1-1000 (типово 100). `format: "text"` дає по рядку `- path [ref=n3] x,y wxh depth=d` на об'єкт.
Refs годяться для `inspect`, `click` і `screenshot {object}`.

### `wait_frames {n | frames, pause?, timeScale?}`
Пропускає `n` (1-600) кадрів рушія; `frames` — псевдонім (так називається поле в `scenario_run`), рівно одне з двох,
обидва разом — `bad-input`. Повертає `{waited:n}`. `timeScale` (>= 0) задає `Time.timeScale` перед очікуванням і повертається у відповіді;
`pause: true` призупиняє цикл після очікування (`paused: true` у відповіді), `pause: false` спершу відновлює призупинений цикл.
Призупинений цикл не рухається, тож звичайне очікування на ньому одразу дає `not-supported` замість тайм-ауту: користуйтеся `step` або `pause: false`. Викликайте після `scenario_open` (щоб відпрацював
`update`) і між зміною та наступним читанням. Програмний рендеринг повільний на важких сценах; тримайте `n`
малим.

### `api_lookup {query, limit?}`
Шукає в довіднику API рушія. Усі слова мають збігатися з іменем, шляхом або описом символу; точні збіги та
збіги за префіксом імені йдуть першими. Повертає `{query, total, results, note?, hint?, staleKnownIssues?}`; `limit` — 1-50 (типово 10).
Кожен збіг — `{name, kind, path, signature, summary, inheritedBy?, knownIssue?, fallback?}`; `signature` завжди задано
(клас чи enum дає `class Name` / `enum Name`).

- Член, який підкласи лише успадковують, перелічено один раз, на класі, що його оголошує; `inheritedBy` — скільки підкласів перелічують його знову.
- Коли жоден символ не збігається з усіма словами, повертаються символи, що збігаються з будь-яким словом, найкращі першими,
  кожен з `fallback: true` і `note`. Приклад: `"UI button onClick"` дає `Button.onClick`.
- **Відсутність збігів узагалі — це `results: []` плюс `hint`, а не помилка.**
- `knownIssue: {gap, summary, workaround}` береться з `known-issues.json` поруч з `api.json`
  (`{"version":1,"issues":[{"symbol":"Input.getAxis","gap":"G10","summary":"...","workaround":"..."}]}`, `symbol` як
  `Class.member` або `Class`). Відсутній файл означає, що проблем немає; пошкоджений ігнорується з одним попередженням у stderr.
  Символи з нього, яких немає в `api.json`, повертаються як `staleKnownIssues`.

## Група керування (`--caps control`)

Детерміноване керування: призупинити цикл, виконати точну кількість кадрів, надіслати ввід, натиснути елемент UI. Цикл призупиняється
для кожної сесії; `scenario_open` знову запускає його. Кожен інструмент потребує можливості рушія в дужках (інакше `not-supported`).

### `pause {}` / `resume {}` [time]
`pause` зупиняє цикл за годинником, `resume` запускає знову; обидва ідемпотентні й відповідають `{paused, frame}`.

### `step {n | frames, dt?}` [time]
Поки цикл призупинено, виконує `n` (0-10000) повних кадрів по `dt` секунд (типово фіксований крок, не більше максимальної дельти рушія;
поза межами — `bad-input`), малюючи кожен. Відповідає `{frame, ran, error?}`: кадр, що кинув виняток, завершує пакет і повідомляється в `error`
`{frame, message, stack?}`, а не як помилка інструмента. На запущеному циклі: `not-supported` (спершу `pause`).

### `input {events}` [input]
Ставить у чергу 1-1000 подій, які застосовуються на початку наступного кадру, також під `pause` + `step`; відповідає `{queued}`. Події:
`{type:"keydown"|"keyup", key}` (значення `KeyCode`: `"Space"`, `"KeyW"`), `{type:"pointermove"|"pointerdown"|"pointerup", x, y, button?}`
(пікселі полотна, кнопка 0-2), `{type:"wheel", dy}` (поділки, вгору — додатне). Одна погана подія відхиляє весь пакет (`bad-input`).
Натиснута кнопка лишається вибраною, тож пізніший Space також її підтверджує.

### `click {id}` [click]
Натискає елемент UI за шляхом чи ref через справжню систему подій: вказівник до центру, натискання, кадр, відпускання, кадр. Потрібен призупинений цикл
(інакше `not-supported`). Відповідає `{clicked, reason?, at}`; відмова (`reason`: `inactive`, `not-interactable`, `covered`, `not-ui`) — це дані
з `clicked: false`. Приклад: `pause`, `click {"id":"HUD/Panel/Grow Button"}`, `step {"n":1}`, потім `inspect` напису.

Коди збоїв мосту стають кодами інструментів: `bad-args` і `capped` — `bad-input`; `not-supported`, `not-found` лишаються; `no-app` і `no-frame`
— `no-session`.

## Група тестів (`--caps test`)

### `scenario_test {src, name?, maxFrames?, format?}` [test]
Запускає власні тести сценарію: файли `tests/*.ts` поруч із `scripts/`, що викликають `ScenarioTest.define(name, async t => ...)`
(`t.frames`, `t.press`, `t.click`, `t.find`, `t.expect(...).toBe | toBeCloseTo | toBeTruthy`; див.
`WebEngineTS/docs/ai/scenario-guide.md`, розділ «Tests for a scenario»). Теку пакують разом із `tests/`
(`build-package.mjs --with-tests --source-maps`); ZIP чи URL запускає тести, які в ньому є. Сценарій відкривається (замінюючи будь-яку відкриту
сесію; правила збоїв завантаження як у `scenario_open`), потім кожен тест, або лише `name`, виконується по черзі на призупиненому циклі;
попередній стан циклу відновлюється. Усі тести ділять один завантажений сценарій, тож тест бачить те, що залишили попередні: пишіть їх незалежними від порядку.

```
{ "status": "pass" | "fail", "passed": 2, "failed": 1,
  "tests": [ { "name": "...", "status": "pass" | "fail" | "error" | "timeout", "frames": 3, "ms": 4.2,
               "failure": { "message": "expected 2 to be 3", "expected": 3, "actual": 2,
                            "source": { "file": "tests/Wrong.ts", "line": 7, "col": 21 } } } ] }
```

- `fail` — не виконано очікування, `error` — виняток, `timeout` — більше за `maxFrames` кадрів (типово 3600, не більше 10000) або 30 с. Тайм-аут
  завершує лише цей тест: наступний виконується, сесія лишається придатною.
- `failure.source` — рядок `tests/<File>.ts` невдалого очікування (перший кадр стеку, що відображається назад через source map);
  `expected` / `actual` довші за 500 символів обрізаються. Стек не повертається.
- `format: "text"` дає по рядку на тест: `fail    name (1 frames, 0.5 ms) tests/Wrong.ts:7:21 - message; expected 3, got 2`.
- Без `tests/`: `{status:"pass", passed:0, failed:0, tests:[], hint}`. Тест, що не компілюється: `{status:"build-failed",
  message, diagnostics}` з місцями `tests/<File>.ts`; `scenario_open` і `scenario_build` ніколи не пакують `tests/`, тож їх це не стосується.
- `name`, якого немає серед тестів: `not-found` зі списком тестів. ScenarioCreator без `--with-tests`: `launch-failed`.

## Група профілювання (`--caps profile`)

### `profile {frames}` [profile]
Вимірює відкритий сценарій протягом `frames` кадрів (1-600) і відповідає кількома сотнями байтів (Kepler, 60 кадрів: менше 4 КБ, закріплено тестом):
`{frames, frameMs:{mean,p95}, phases:{fixedUpdate,update,lateUpdate,render}, top:[{name,ms,calls}], drawCalls, triangles, heapMb}`.
Мілісекунди — середні за кадр (`phases`) або суми за прогін (`top`: найдорожчі виклики скриптів, як `Class.update`, і регіони
`Profiler.sample`). На час прогону цикл призупиняється й повертається як був. `no-session` до `scenario_open`.

## Група зміни (`--caps mutate`)

Змінює живу сцену. **Типово вимкнено**: без групи інструмента немає в списку, а виклик відповідає `not-found` з назвою
`--caps mutate`, і браузерний хост ніколи не відкриває запис (рушій відмовляє `set` та іншим з `locked`). Кожен виклик
потребує можливості мосту `write`.

### `mutate {op, ...}` [write]
| `op` | поля | робить | відповідає |
|---|---|---|---|
| `set` | `path`, `value` | записує одне поле; `path` — `<шлях об'єкта чи ref>/<Component>.<field>[.sub]`, `value` — серіалізована форма | `{diff:{path,before,after}}` |
| `call` | `id`, `component`, `method`, `args?` | викликає публічний метод, оголошений у скрипті сценарію (не компонент рушія, без префікса `_`) | `{returned}` |
| `add` | `id`, `type` | додає зареєстрований компонент | `{diff:{path,before:null,after}}` |
| `remove` | `id`, `type` | видаляє перший (або `Type[k]`) компонент цього типу | `{diff:{path,before,after:null}}` |

`before` — поле в серіалізованому вигляді, тож запис його назад скасовує `set`. Поля, які операція не використовує, або відсутнє поле —
`bad-input` до будь-якої роботи браузера; невідомий об'єкт, компонент чи поле — `not-found`. Приклад, на Kepler: `{"op":"set",
"path":"UI Canvas/Slider <speed slider>/Slider.value","value":0.9}`, потім `inspect {"id":"@scenario"}` показує `_speedFactor: 0.9`
(обробник слайдера спрацював). Ref в `id` чи `path` має походити з `scene_tree`, `query` або `visible` цієї сесії.

### `session_close {}`
Закриває браузер і звільняє його файли. Повертає `{closed:true}` (`false` після втраченої сесії);
`no-session`, якщо нічого не відкрито.

## `wetools`

```
wetools <інструмент> ['<json-аргументи>' | -] [--root тека]... [--timeout ms] [--out тека]
wetools batch [параметри]      по одному JSON-об'єкту {"tool","args"} на рядок stdin, по одному JSON-рядку у відповідь
wetools --list
```

Друкує рівно той JSON, що повертає інструмент MCP. Код виходу 0 — успіх, 1 — помилка інструмента або коли `scenario_run`/`scenario_open`/`scenario_build` відповідають статусом, відмінним від
`ok`/`open` (`error`, `timeout`, `load-failed`, `build-failed`), 2 — помилка використання. `batch` зупиняється після першого невдалого виклику й завершується з кодом 1;
`--keep-going` виконує всі рядки. `result` рядка `batch` — розібраний JSON або простий рядок для виклику з `format: "text"` (те, що друкує `wetools <інструмент>`). **Кожен виклик `wetools <інструмент>` — окремий процес**, тому між двома викликами сесії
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
