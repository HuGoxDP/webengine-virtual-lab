# Інструменти webengine

П'ятнадцять основних інструментів і додаткові групи над однією живою сесією браузера. Вони доступні двома способами з однаковими
назвами, входами та JSON:

- `webengine-mcp` — stdio MCP-сервер, ідентифікатор сервера `webengine`.
- `wetools <інструмент> '<json>'` — ті самі інструменти як CLI для агентів без MCP.

Інструменти поділено на групи. `core` увімкнено завжди; інші вказують через `--caps a,b` (або `WETOOLS_CAPS=a,b`;
прапорець сильніший):

| група | інструменти |
|---|---|
| `core` | `scenario_build`, `scenario_open`, `scenario_run`, `scene_tree`, `query`, `inspect`, `logs`, `screenshot`, `memory`, `visible`, `wait_frames`, `api_lookup`, `get_guide`, `batch`, `session_close` |
| `control` | `pause`, `resume`, `step`, `seed`, `input`, `click`, `record`, `replay`, `replay_to_test`, `capture_frames` |
| `test` | `explore`, `scenario_test`, `scenario_lint`, `screenshot_compare` |
| `profile` | `profile`, `perf_check` |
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

## Ресурси й підказки (MCP)

Сервер також публікує AI-документацію лише для читання, щоб клієнтові не потрібні були шляхи до неї: `resources/list` дає
`webengine://docs/scenario-guide`, `llms` (повне API), `unity-map`, `known-issues` і `tools` (цей файл). Документи рушія
читаються з теки `api.json` (`WETOOLS_API_JSON`, типово `../WebEngineTS/docs/ai`); нечитний файл, невідоме ім'я чи будь-який
інший uri — це помилка MCP, а не збій. У `wetools` ресурсів немає; інструмент `get_guide` повертає той самий текст.

Шість підказок (`prompts/list`, `prompts/get`) дають порядок інструментів і пастки для одного завдання: `write-scenario` (прочитати
ресурси, потім цикл `scenario_build`, `scenario_run`, `scenario_test`), `debug-invisible`, `frame-spike`, `leak-after-reload`,
`write-test` і `play-test`.

## Анотації

Кожен інструмент у `tools/list` має анотації MCP: `title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`. Інструменти читання
(`scene_tree`, `query`, `inspect`, `logs`, `screenshot`, `memory`, `visible`, `api_lookup`, `get_guide`, `scenario_build`) лише для читання.
Руйнівні (замінюють чи закривають сесію, можуть перезаписати файл або змінити сцену): `scenario_open`, `scenario_run`, `batch`,
`record`, `replay`, `scenario_test`, `scenario_lint`, `explore` (замінює сесію і пише файли відтворення), `screenshot_compare` (може замінити еталон), `perf_check` (може замінити базові значення), `mutate` і `session_close`.
За підказками клієнт може вирішити, про що питати користувача.

## Помилкові виклики

Помилка в назві аргумента, значенні переліку чи назві клавіші — це `bad-input`, що називає найближчу чинну назву й друкує форму виклику:
`unknown argument "nmae"; did you mean "name"?. Usage: query {name?, match?, ...}`. Коли нічого схожого немає, друкується лише рядок
використання. Назви клавіш (події `input`) звіряються з переліком `KeyCode` рушія (читається один раз при запуску з
`engine/WebEngineTS.d.ts`; без нього береться фіксована копія назв KeyboardEvent.code): `"Spce"` відхиляється з `did you mean "Space"?`.
Невідома назва інструмента обробляється так само.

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

### `scenario_run {src, gpu?, frames?, shots?, detail?, file?}`
Користуйтеся для разової перевірки (чи завантажується, що пише в лог, як виглядає); не тоді, коли потім читатимете чи крокуватимете сцену (`scenario_open`) або лише хочете знати, чи компілюється (`scenario_build`).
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
Користуйтеся, коли потрібна сама ієрархія чи її перегляд рівень за рівнем; не коли шукаєте один об'єкт чи тип компонента (`query`).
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

### `query {name?, match?, with?, without?, active?, limit?, cursor?, fields?, format?, file?}`
Знаходить об'єкти без вивантаження дерева. `name` збігається як `exact` (типово), `prefix` або `contains`; `with` / `without` —
назви типів компонентів, які об'єкт має мати всі / не мати жодного; `active` порівнює власний прапорець об'єкта. Повертає
`{count, nextCursor?, truncated?, limitCapped?, hits:[{ref, path, name, components, fields?}]}` (Transform у `components` пропущено).
Користуйтеся, коли шукаєте об'єкти за іменем, компонентом чи прапорцем активності; не коли потрібна вся ієрархія (`scene_tree`) чи один відомий об'єкт (`inspect`).
`limit` — розмір сторінки, типово 250 (макс. 2000). Збігів більше за сторінку: `nextCursor` (останній ref сторінки) повертають як `cursor`
з тим самим запитом для наступної сторінки; курсор, що не є збігом цього запиту, — `bad-input`. `truncated` означає, що відповідь обрізав власний
ліміт рушія в 2000 збігів. `fields` (до 10 ключів результату `inspect`, через крапку для
вкладених, напр. `world.position`, `parent`) заповнюється одним читанням рушія на кожен збіг, тож `limit` тоді обмежено
50 (`limitCapped`). `format: "text"` дає один рядок на збіг і підсумок `# N hits`. Приклад: `{"with":["LineRenderer"],"format":"text"}`.

### `inspect {id}`
Серіалізований вигляд об'єкта: ім'я, стан активності, transform, компоненти та їхні поля, а також `ref`, `parent` (ref або null),
`activeInHierarchy` і `world` (`position`, `rotation`, `scale`). `id` — шлях в ієрархії, ref (`n42`) або `@scenario`: `{class, fields}`
запущеної поведінки сценарію (`truncated`, коли рушій обрізав). Невідомий id — `not-found`. Ref дійсний лише в сесії, що його видала:
після `scenario_open` / `session_close` або після знищення об'єкта відповідь — `not-found` з порадою повторити `query`.

### `file`
`scene_tree`, `query`, `logs`, `scenario_run`, `memory`, `visible`, `profile` і `get_guide` приймають `file`: повний вивід (`scene_tree`,
`query` і `visible`: усі рядки, якщо не задано `limit`; у вказаному `format`) записується туди, а відповідь — `{file, summary:{bytes, ...}}`.
`screenshot` теж приймає `file`: записується зображення (`.png` для png, `.jpg` чи `.jpeg` для jpeg), а відповідь — `{file, summary:{type,
mimeType, bytes, width?, height?}}` без вмісту-зображення. Текстовий файл має закінчуватися на `.json`,
`.txt`, `.md`, `.log` або `.csv`. Будь-який шлях веде всередину дозволеного кореня (відносний — від першого). `..`, UNC, інші диски, схеми URL,
імена потоків, імена пристроїв і посилання назовні — це `bad-input`, а шлях перевіряється до початку запуску сценарію.
Відсутні теки створюються. Файл, що вже існує, **ніколи** не замінюється, якщо його не записали ці інструменти раніше в цьому процесі сервера.

### `logs {sinceSeq?, limit?, types?, filter?, includeStack?, detail?, file?}`
`{entries:[{seq, frame, time, level, message, count?, stack?}], nextSeq, dropped, truncated?}`: вивід консолі та необроблені
винятки, які видав сценарій (`Debug.log/warn/error`, `console.*`). Передайте останній `nextSeq` як `sinceSeq`,
щоб прочитати лише нові записи. `dropped` рахує записи, що випали з кільцевого буфера.
Типово стисло: `stack` лише в `error`/`exception`, однакові записи підряд згорнуті в один з `count`.
`types` лишає тільки ці рівні (`log`, `info`, `warn`, `error`, `exception`); `filter` — повідомлення, що містять текст
(без урахування регістру); `includeStack: true` лишає всі стеки; `limit` лишає останні N після згортання (`truncated` — скільки обрізано);
`detail: "full"` повертає кожен запис як було записано, зі стеками. `file` зберігає відповідь (див. `file`).

### `screenshot {type?, file?, camera?, object?, width?, height?}`
Сторінка як блок-зображення (`"png"` типово або `"jpeg"`) плюс `{type, mimeType, bytes}`.
З `camera` (вигляд цієї камери), `object` (кадр, обрізаний до цього об'єкта; шлях або ref) чи розміром рушій малює
малий знімок, вписаний у `width` x `height` (кожне 1-2048, типово 512; більше 2048 — `bad-input` ще до браузера), і відповідь
містить також `width`, `height`. Невідомий об'єкт чи камера — `not-found`.
`wetools` зберігає файл у `--out` (типово `./out`) і друкує шлях у stderr (у `batch` — у `images`).

### `memory {file?}`
Звіт рушія про пам'ять (об'єкти, текстури, геометрія, лічильники рендерера, формати текстур).

### `visible {camera?, limit?, cursor?, format?, file?, why?}`
Об'єкти з рендерером, які бачить камера (типово головна), від найближчого: `{count, nextCursor?, truncated?, hits:[{ref, path, rect:{x,y,w,h}, depth}]}`
з рамками в пікселях полотна. Користуйтеся, коли потрібно, що бачить камера, з екранними рамками для кліку чи обрізання; не коли потрібна вся ієрархія (`scene_tree`). `limit` — розмір сторінки, 1-1000 (типово 100); `nextCursor` повертають як `cursor` для наступної
сторінки (вигляд читається наново, тож курсор об'єкта, якого вже не видно, — `bad-input`); `truncated` означає, що відповідь обрізав ліміт рушія в 1000. `format: "text"` дає по рядку `- path [ref=n3] x,y wxh depth=d` на об'єкт.
Refs годяться для `inspect`, `click` і `screenshot {object}`.

**`why: <шлях|ref>`** відповідає, чому один об'єкт не видно, замість списку (несумісний з `camera`, `limit`, `cursor`, `format`, `file`):
`{ref, path, checks:[{id, ok, detail}], firstFailing?, unchecked?}`. Перевірки йдуть по черзі: `inactive-self`, `inactive-parent` (detail називає
шлях найближчого неактивного предка), `zero-scale` (світовий масштаб із 0, NaN чи Infinity), `renderer-disabled` (усі рендерери об'єкта вимкнено),
`layer-culled` (шар об'єкта виключено `cullingMask` кожної активної ввімкненої камери, знайденої через `query`), `transparent` (усі матеріали мають
opacity 0; `transparent: true` з opacity вище 0 видно), потім `outside-frustum` — він виводиться: усі попередні
перевірки пройдено, але `visible` не перелічує об'єкта (додається лише коли вони пройдені). Об'єкт без рендерера проходить три перевірки рендеру.
На збірці рушія без можливості мосту `render-state` (читається раз на сесію) `renderer-disabled`, `layer-culled` і `transparent` натомість
перелічені в `unchecked`; їх ніколи не вгадують. Невідомий шлях чи ref — `not-found`.

### `wait_frames {n | frames, pause?, timeScale?}`
Пропускає `n` (1-600) кадрів рушія; `frames` — псевдонім (так називається поле в `scenario_run`), рівно одне з двох,
обидва разом — `bad-input`. Повертає `{waited:n}`. `timeScale` (>= 0) задає `Time.timeScale` перед очікуванням і повертається у відповіді;
`pause: true` призупиняє цикл після очікування (`paused: true` у відповіді), `pause: false` спершу відновлює призупинений цикл.
Призупинений цикл не рухається, тож звичайне очікування на ньому одразу дає `not-supported` замість тайм-ауту: користуйтеся `step` або `pause: false`. Викликайте після `scenario_open` (щоб відпрацював
`update`) і між зміною та наступним читанням. Програмний рендеринг повільний на важких сценах; тримайте `n`
малим.

### `get_guide {topic, file?}`
Повертає AI-посібник простим текстом, рівно те, що `resources/read` повертає для `webengine://docs/<topic>`, для клієнтів без ресурсів MCP
(і для `wetools`). `topic`: `scenario-guide`, `llms`, `unity-map`, `known-issues`, `tools`. Нечитний документ рушія — `not-found`
(виконайте `npm run docs:ai` у WebEngineTS або задайте `WETOOLS_API_JSON`).

### `report_gap {title, found, evidence, workaround?, file}`
Пише чернетку опису прогалини рушія у markdown: рядок для таблиці Open у `ENGINE-GAPS.md` (`| # | Gap | Found in | Found against | Detail |`) і
детальний запис (де знайдено, докази, що натомість робить споживач). Він ніколи не редагує `ENGINE-GAPS.md`: ви перевіряєте прогалину на поточній збірці, потім додаєте її.
`file` — шлях `.md` усередині дозволеної теки (відносно першої; `bad-input` поза нею або для іншого розширення; наявний файл замінюється лише
якщо його написали ці інструменти). «Found against» — збірка рушія відкритої сесії, інакше позначено як невідому. Відповідає `{file}`.

### `batch {calls, stopOnError?}`
Виконує до 25 викликів `{tool, args}` по черзі на одній сесії й відповідає `{results:[{tool, ok, result?|error?}]}`: `result` — це
JSON інструмента (простий текст для викликів з `format: "text"` і `get_guide`), `error` — його `{code, message}`. Невдалий виклик — окремий рядок,
решта виконується, якщо не задано `stopOnError` (тоді результати закінчуються невдалим рядком). Інструмент вимкненої групи — рядок `not-found`. Зображення
рядків `screenshot` ідуть після тексту (`images: 1` у рядку; не більше 8 викликів screenshot). До виконання відхиляються як `bad-input`: понад 25 викликів і
`batch`, `session_close`, `scenario_open`, `scenario_run`, `record`, `replay`, `perf_check` та `explore` усередині batch (`scenario_open`, `scenario_run`, `replay`, `perf_check`, `explore` і `record start` замінюють сесію, `session_close` її завершує, а `record` відхиляється цілком, включно зі `stop`). Назвою batch звуться дві речі. MCP-інструмент `batch` (і `wetools batch '<json>'`, що його викликає) відхиляє перелічені вище інструменти. `wetools batch` без аргумента — це режим рядків stdin нижче: він викликає кожен інструмент напряму на одній спільній сесії, тож `record`, `replay`, `perf_check` і `scenario_open` там працюють, у будь-якому порядку.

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

### `seed {value}` [random]
Задає зерно `Random` відкритого сценарію (ціле, додатне чи від'ємне): послідовність тоді повторюється, тож два запуски з тим самим зерном і тим самим
вводом дають однакові значення. Відповідає `{seed}`. Викликайте після `scenario_open` (який починає свіжу сторінку й скидає зерно) і до того, як станеться щось випадкове;
із `pause` і `step` прогін детермінований.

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
з `clicked: false`. Шлях чи ref, що не називає жодного об'єкта, — не відмова, а помилка `not-found` (усередині `replay` це розбіжність з `actual: "not-found"`). Приклад: `pause`, `click {"id":"HUD/Panel/Grow Button"}`, `step {"n":1}`, потім `inspect` напису.

### `record {action, src?, file?, seed?, checkpointEvery?, paths?}` [time]
Записує сеанс гри, щоб його можна було відтворити точно. **`start` замінює відкриту сесію**: він заново відкриває `src` (типово — джерело відкритої сесії)
зі `Random`, заданим (`seed`, типово 1) *до* завантаження сценарію, і з циклом, призупиненим на кадрі 0 (жоден кадр за годинником не виконується),
у тому самому стані, з якого починає `replay`, тож випадковість Awake/Start і час кадрів не можуть відрізнятися. Він зберігає позу кожного об'єкта з рендерером
на кадрі 0 (не більше 300). Відповідає `{recording, scenario, seed, dt, checkpointEvery, frame, file, tracking, objects?, warnings?}`.
Під час запису `input`, `step` і `click` працюють як завжди й записуються з індексом кадру `f`, на якому почалися; кожні `checkpointEvery`
кадрів (типово 30) і при `stop` зберігається світова поза (`position`, кватерніон `rotation`, `scale`) до 20 шляхів: заданих `paths`
(шляхи ієрархії, не refs) або об'єктів із рендерером, що рухались, з'явились чи були ввімкнені або вимкнені (`activeSelf`) від кадру 0 (відстежений об'єкт лишається відстежуваним). Кожен рядок зберігає також `active`. Коли сценарій змінює стан, не рухаючи нічого з рендерером (текст лічильника, панель, поле компонента), передайте `paths` з важливими об'єктами: запис із 0 контрольних точок нічого не перевіряє, тому `stop` відповідає `warning` про це. `click` за
ref зберігається за шляхом. `resume`, `wait_frames` з `pause: false`, `seed` і `mutate` під час запису — `not-supported`: цикл має лишатись
призупиненим, а сцена незмінною. `stop {file?}` записує JSON (`file` типово той, що в `start`, інакше `recording.json`; усередині
дозволеної теки, ніколи поверх файлу, якого ці інструменти не писали) і відповідає `{file, scenario, seed, frames, events, checkpoints, warnings?}`; без
запису, що триває, це `bad-input` (`scenario_open`, `scenario_run` чи `session_close` завершують запис). Усередині інструмента `batch` відхиляється; виконуйте його через `wetools batch` (рядки stdin), де start, дії та stop ділять одну сесію:

```
printf '%s\n' '{"tool":"record","args":{"action":"start","src":"Scenarios/Clicker","file":"run1.json","paths":["Sphere"]}}' \
              '{"tool":"click","args":{"id":"HUD/Panel/Grow Button"}}' \
              '{"tool":"step","args":{"n":40}}' \
              '{"tool":"record","args":{"action":"stop"}}' | wetools batch --caps control --root ../ScenarioCreator
```
Не охоплено: `Math.random`, час за годинником, справжній (людський) ввід DOM. Файл:

```
{"version":1, "scenario":"Clicker", "src":"...", "build":{"version","builtAt"}, "seed":1, "dt":0.0166, "checkpointEvery":30,
 "events":[{"f":0,"call":"input","args":{"events":[...]}}, {"f":0,"call":"step","args":{"n":40}}, {"f":40,"call":"click","args":{"id":"HUD/..."}}],
 "checkpoints":[{"f":30,"path":"Sphere","position":[x,y,z],"rotation":[x,y,z,w],"scale":[x,y,z],"active":true}]}
```
`dt` — крок за замовчуванням; `step` зі своїм `dt` несе його в аргументах. `active` необов'язкове (файли, записані до нього, читаються; версія лишається 1).
Файл, записаний `explore`, не має контрольних точок і має необов'язковий верхньорівневий `expect: {kind, message}`: знахідку, яку він відтворює.

### `replay {src, file}` [time]
Заново відкриває `src` із зерном запису, призупиненим на кадрі 0 (замінює відкриту сесію), застосовує кожну подію на її кадрі під `step` і
порівнює кожну контрольну точку **точно**. Відповідає `{status:"pass", frames, checkpoints}` або `{status:"diverged", frames, firstDivergence:{f, path,
field, expected, actual}}`, де `field` — `position.x`, `rotation.w`, `scale.y`, `active` (інакше ввімкнено чи вимкнено), `exists` (об'єкта немає або він новий) чи `click` (клік
відхилено). Файл з `expect` (збережений `explore`) також відповідає `reproduced: true|false`: під час відтворення побачено ту саму знахідку (вид і повідомлення; відтворення на ній зупиняється; `spike` ніколи не відтворюється, з попередженням). `warnings` називає збірку рушія чи фіксований крок, що відрізняються від запису. `bad-input`: файл іншого сценарію
(обидві назви в повідомленні), інша версія схеми, файл, що не є записом, або поза дозволеними теками. Усередині `batch` відхиляється.
Запис живе стільки, скільки збірка, що його зробила: інша збірка рушія може законно розійтись.

### `capture_frames {every, count, dir}` [time, capture2]
Пронумеровані знімки призупиненої сцени: `count` разів (1-300, більше — `bad-input`) виконує `every` кадрів (1-600) і записує весь
кадр у `<dir>/frame-0001.png`, `frame-0002.png` тощо, тож лічильник кадрів зростає на `every` x `count`. `dir` — усередині
дозволеної теки (відносний — від першої; `bad-input` поза нею, з `..` або коли `frame-NNNN.png` уже є, перевіряється до виконання
кадрів). Цикл має бути призупинений (інакше `not-supported`) і запис не може тривати. Відповідає
`{dir, files, frame, ffmpeg, error?}`: `ffmpeg` — командний рядок, що склеює кадри в `frames.mp4` (60 / `every` кадрів на секунду);
він лише друкується, ніколи не виконується. Кадр, що кинув виняток, завершує прогін раніше: `files` рахує записане, а `error` каже чому.

### `replay_to_test {src, file, name}` [time]
Записує `<src>/tests/<name>.ts` із запису; браузер не потрібен. `src` має бути текою сценарію (`bad-input` для ZIP чи URL), `name` — 1-64 літери,
цифри, `-` чи `_` (`bad-input` для роздільників шляху), запис іншого сценарію чи наявний файл — `bad-input`. Події стають
`t.press(key, hold)`, `t.frames(n)` і `t.click(path)`, кожна контрольна точка — перевіркою пози об'єкта через `toBeCloseTo`, після `Random.seed(seed)`.
`not-supported` з причиною: `step` з `dt`, відмінним від типового (тест крокує фіксованим кроком), ввід вказівником чи колесом, клавіша,
утримувана під час іншого вводу або ніколи не відпущена. Відповідає `{file, frames, hint?}`. Тест очікує свіжовідкритий сценарій: запускайте його окремо
(`scenario_test {names:[name]}`); натискання клавіші в тесті коштує на один кадр більше (`press` відпускає на наступному кадрі), ніж у записі, тож
сценарії, стан яких залежить від часу кадрів, можуть відрізнятися.

Коди збоїв мосту стають кодами інструментів: `bad-args` і `capped` — `bad-input`; `not-supported`, `not-found` лишаються; `no-app` і `no-frame`
— `no-session`.

## Група тестів (`--caps test`)

### `scenario_test {src, name?, names?, include?, maxFrames?, format?}` [test]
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
- `names` запускає лише ці тести (в порядку сценарію); `name` і `names` разом — `bad-input`. `include: "failing"` перелічує лише тести,
  що не пройшли; `passed` / `failed` рахують увесь прогін.
- `name`, якого немає серед тестів: `not-found` зі списком тестів. ScenarioCreator без `--with-tests`: `launch-failed`.

### `explore {src, seed?, frames?, actions?, out?, spikeFactor?}` [time, input]
Грає сценарій навмання, щоб знайти помилки. Відкриває `src` із зерном (`seed`, типово 1) призупиненим, як `record start` (замінює відкриту сесію), і
виконує `frames` кадрів (1-20000, типово 600; поза межами `bad-input`) порціями по 10. Кожна порція починається з однієї випадкової дії, обраної ГПВЧ із зерном `seed`:
клавіша зі списку KeyCode рушія, яку згадують скрипти сценарію (`key`, утримується 1-3 кадри), клік по кнопці, перемикачу, випадному списку чи повзунку, знайдених
через `query` (`click`), або рух вказівника (`pointer`); `actions` обирає види (типово всі). Сценарій без UI і без згадок клавіш усе одно виконується
(рухи вказівника і кроки). Після кожної порції перевіряється: нові записи журналу мосту рівня `exception` чи `error` (запис `error` про викид у зворотному виклику — це
`exception`, інший — `console-error`) і неперехоплені помилки сторінки; світова позиція NaN (`nan`) або понад 1e6 (`runaway`); знахідки живого lint
із серйозністю `error` (`lint`, кожну третю порцію, на кадрі 0 і в кінці, не більше 200 об'єктів); і лише з `spikeFactor` (1.1-1000) час кадру порції понад задану кількість
медіан (`spike`; шумить через годинник, порції до 5 мс не рахуються). Перша знахідка завершує прогін і записується як файл відтворення
`<out>/explore-<seed>-<kind>-f<frame>-<id>.json` (`out` типово `explore`, усередині дозволеної теки; ніколи не поверх файла, якого ці інструменти не писали; перевіряється до прогону).
Знахідка на кадрі 0 дає відтворення без подій. Відповідає `{runs:1, frames, findings:[{kind, frame, message, path?, replay}]}` (`findings` порожній, коли прогін чистий);
`message` — лише перший рядок. Сценарій, що не завантажується, дає `status: load-failed` чи `build-failed`, як `scenario_open`. Те саме зерно й параметри дають той самий прогін.
Не охоплено: кілька прогонів в одному виклику, зменшення збійного вводу. Файли відтворення з рухами вказівника не можуть стати тестами: `replay_to_test` відхиляє ввід вказівника.
Усередині `batch` відхиляється. `wetools` завершується з кодом 1, коли щось знайшов або не завантажив.

### `screenshot_compare {name, camera?, object?, threshold?, maxDiffPercent?, update?}` [capture2]
Користуйтеся, коли зміна не повинна змінити вигляд сцени; не коли просто хочете побачити кадр (`screenshot`).
Звіряє відкриту сцену з `<тека сценарію>/tests/__golden__/<name>.png`; `name` — літери, цифри, `-` і `_` (роздільники шляху —
`bad-input`). Тека — та, що завантажив `scenario_open`: джерело ZIP чи URL — `bad-input`. Кадр (усе
полотно, вигляд `camera` чи обрізка `object`, не більше 2048 px зі сторони) порівнюється на сторінці піксель за пікселем із кольоровою відстанню YIQ,
як у pixelmatch: піксель відрізняється вище `threshold` (0-1, типово 0.1), якщо це не згладжування. Перевірка проходить, поки
`diffPercent` не більше за `maxDiffPercent` (типово 0.1). Спершу призупиніть і крокуйте, щоб кадр був однаковий щоразу.
- `update: true` записує еталон і супутній `<name>.json` `{build, renderer, size}` (`renderer` — `software` чи `gpu`) і відповідає `{status:"pass", updated:true, golden, ...}`.
- Без нього: `{status, diffPixels, diffPercent, width, height, files?:{actual, diff}, note?}`. Невдача записує `<name>.actual.png` і `<name>.diff.png` (червоне — змінене, жовте — згладжування) поруч з еталоном. Успіх прибирає застарілі.
- Відсутній еталон — `not-found` (повідомлення каже викликати з `update`). Еталон іншого розміру дає невдачу з обома розмірами в `note` і без diff PNG.
- `note` також каже, коли еталон походить з іншої збірки рушія чи іншого рендерера, і коли перший знімок був суцільно чорним (його знімають ще раз).

### `scenario_lint {src, baseline?, live?, frames?}` [test]
Знаходить проблеми сценарію до випуску: `{findings:[{rule, severity: "error"|"warn", file?, path?, message, fix}], suppressed, live?}`.
`src` — тека чи ZIP (теку читають як файли, компілятор не потрібен). Перевіряється `scenario.meta.json` теки чи `manifest.json` ZIP.

| Правило | Серйозність | Спрацьовує, коли |
|---|---|---|
| `meta-type` | error | відоме поле має хибний тип (`graded: "yes"`) або файл не є JSON-об'єктом |
| `meta-unknown-key` | warn | ключ не є відомим полем (ключі з `_` — коментарі) |
| `entry-missing` | error | `entryScene` називає файл, якого немає в `assets/` |
| `tests-missing` | warn | скрипт використовує `ScenarioTest`, але файлу в `tests/` немає |
| `script-unused` | warn | скрипт недосяжний із вхідного через відносні імпорти |
| `asset-missing` | error | ресурсу з маніфеста немає в ZIP (лише ZIP: у теки маніфеста немає) |
| `not-found` | error | у ZIP немає `manifest.json` |
| `dup-sibling` | warn | live: двоє сусідів мають однакове ім'я (`path` — другий) |
| `bad-scale` | error | live: локальний масштаб з NaN, Infinity чи 0 |
| `no-camera` / `no-light` | error / warn | live: у сцені немає `Camera` / жодного `*Light` |
| `missing-component` | error | live: компонент, скрипт якого не зареєстровано |
| `texture-budget` | warn | live: оцінена пам'ять текстур понад 256 МБ (змінна `WETOOLS_LINT_TEXTURE_MB`) |
| `drawcall-budget` | warn | live: понад 1500 викликів малювання (змінна `WETOOLS_LINT_DRAWCALLS`) |

- `live: true` відкриває сценарій (замінюючи відкриту сесію), виконує `frames` кадрів (1-600, типово 5) і перевіряє сцену; `live` у
  відповіді — `{status:"checked", scanned, truncated?}` або `{status:"load-failed" | "build-failed", code, message}` зі збереженими статичними знахідками.
  Масштаб перевіряється не більше ніж у 2000 об'єктів.
- `baseline` — JSON-файл усередині дозволеної теки: список `{rule, file?, path?}`. Знахідка пригнічується, коли правило збігається і кожен
  заданий `file` / `path` рівний; `suppressed` їх рахує. Файл поза коренями чи не список — `bad-input`, відсутній — `not-found`.

## Група профілювання (`--caps profile`)

### `perf_check {src, frames?, baseline?, update?, tolerancePercent?, floorMs?}` [profile]
Користуйтеся, коли зміна не повинна зробити сценарій важчим чи повільнішим; не коли потрібні числа запущеної сцени (`profile`, `memory`).
Відкриває теку сценарію `src` (замінюючи відкриту сесію; ZIP чи URL — `bad-input`), виконує 5 прогрівних кадрів, вимірює `frames`
(1-600, типово з базових значень, інакше 300) через `profile` і `memory` мосту й порівнює з `tests/perf.baseline.json`
(`baseline` називає інший `.json` у теці). Базові значення — `{build, frames, meanMs, p95Ms, drawCalls, triangles, textures, vramMb}`
(`textures` — `renderer.textures`, `vramMb` — оцінена пам'ять текстур у МБ). `drawCalls`, `triangles` і `textures` мають збігатися
точно, `vramMb` — у межах 1 %, `meanMs` і `p95Ms` проходять, коли зросли щонайбільше на `tolerancePercent` (типово 25) **або** щонайбільше на `floorMs` (типово 2 мс; швидший прогін проходить). Поріг — це рівень шуму малої сцени: субмілісекундні базові значення інакше падали б від будь-якого збою планувальника, а програмний рендеринг гойдає p95 на мілісекунди. `floorMs: 0` дає сувору перевірку у відсотках. Виклик триває 10-60 с (запуск браузера плюс кадри), тож крок оболонки має мати понад 120 с.
Відповідає `{status:"pass"|"fail", metrics:[{name, baseline, actual, ok}], failed?:[name], note?}`; `note` каже, коли базові значення походять з
іншої збірки рушія чи виміряли іншу кількість кадрів. `update: true` записує базові значення з цього прогону й відповідає `{status:"pass", updated:true, file, metrics}`.
Відсутні базові значення — `not-found`. Час належить машині, що його виміряла: записуйте базові значення там, де працює перевірка.

### `profile {frames, file?}` [profile]
Користуйтеся, коли кадри повільні чи нерівні й потрібні числа; не коли потрібні лічильники пам'яті (`memory`) чи одне поле (`inspect`).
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
wetools doctor [--engine-dir тека] [--no-launch]
```

Друкує рівно той JSON, що повертає інструмент MCP. Код виходу 0 — успіх, 1 — помилка інструмента або коли `scenario_run`/`scenario_open`/`scenario_build` відповідають статусом, відмінним від
`ok`/`open` (`error`, `timeout`, `load-failed`, `build-failed`), або коли перевірку не пройдено: `replay` `diverged`, `perf_check`, `screenshot_compare` чи `scenario_test` зі статусом, відмінним від `pass` (`fail`, `build-failed`, `load-failed`), `scenario_lint` зі знахідкою серйозності `error` (попередження дають 0), 2 — помилка використання. CI-крок може покладатися на код виходу. `batch` зупиняється після першого невдалого виклику й завершується з кодом 1;
`--keep-going` виконує всі рядки. `result` рядка `batch` — розібраний JSON або простий рядок для виклику з `format: "text"` (те, що друкує `wetools <інструмент>`). **Кожен виклик `wetools <інструмент>` — окремий процес**, тому між двома викликами сесії
немає: `scene_tree` після окремого `scenario_open` відповість `no-session`. Кожна послідовність зі станом потребує одного виклику `batch`: `record` start, дії, stop; `screenshot_compare` після `scenario_open` + `pause` + `step`; `click` після `pause`. Користуйтеся `wetools batch`, який тримає
одну сесію на всі свої рядки:

```
printf '%s\n' '{"tool":"scenario_open","args":{"src":"Scenarios/Kepler"}}' \
              '{"tool":"scene_tree","args":{"limit":5}}' \
              '{"tool":"session_close","args":{}}' | wetools batch --root ../ScenarioCreator
```

Кожен рядок виводу — `{"tool", "isError", "result", "images"?}`. `scenario_build`, `scenario_run` та
`api_lookup` не потребують сесії й працюють як одиночні виклики.

Тека сценарію поза репозиторієм Agent: `scenario_open` і `scenario_test` приймають її як `src`, а `--root` має
її охоплювати. Відносний `src` починається з першого `--root` (типово — тека, що містить цей репозиторій), а не з поточної теки.

```
node bin/wetools.mjs --caps test scenario_test '{"src":"my/scenario"}' --root ..
node bin/wetools.mjs scenario_open '{"src":"my/scenario"}' --root ..
```

(З `--root ..` `my/scenario` — це `../my/scenario`. `--caps test` вмикає `scenario_test`.)

### wetools doctor

Перевіряє, що потрібно для запуску, і друкує по рядку на перевірку, а під кожною невдачею — рядок `fix:`:
збірку рушія в `engine/` (версія `BuildInfo` і час збірки), файл оголошень, де знайдено Playwright,
швидкий запуск і закриття браузера (Edge, вбудований Chromium чи `WETOOLS_BROWSER_PATH`),
ScenarioCreator (`WETOOLS_SCENARIO_CREATOR` чи сусідня тека) і чи його `build-package` підтримує
`--with-tests`, та `api.json` (`WETOOLS_API_JSON` чи сусідній WebEngineTS). Код виходу 1, якщо бракує збірки
рушія, Playwright чи браузера, інакше 0; відсутні ScenarioCreator, `--with-tests` чи `api.json` — це
`warn` (ZIP усе одно запускаються). `--engine-dir` шукає збірку деінде; `--no-launch` пропускає запуск браузера (офлайн чи CI).
Без браузера рядок fix називає три способи: встановити Edge, `npx playwright install chromium` у
`virtual-lab/e2e` або задати `WETOOLS_BROWSER_PATH`.

## Робочий процес P3

`scenario_lint` (статично, потім `live: true`) перед запуском; `scenario_open` і `scenario_run`, щоб побачити роботу;
`record` / `replay` під час гри, `replay_to_test`, щоб перетворити вдалий прогін на тест; `screenshot_compare` і
`perf_check`, щоб контролювати вигляд і швидкість (під `wetools` послідовності record і screenshot_compare йдуть в одному `wetools batch`); `scenario_test` наприкінці, з `include: "failing"` під час виправлень.
Коли якийсь крок узагалі не стартує, спершу виконайте `wetools doctor`.

## Як читати результат

- Сценарій не з'являється або `status` не `ok`: прочитайте `errors` (scenario_run) чи `logs`, потім виправте
  файл у місці зі `stack`; скарги компілятора TypeScript приходять від `scenario_build`.
- Порожній чи чорний знімок: немає `Camera` з тегом `MainCamera` або перед нею нічого немає; перевірте
  об'єкт через `scene_tree` і `inspect` (`active` та компоненти).
- Поведінка в часі: `wait_frames`, потім знову `inspect` і порівняйте.
