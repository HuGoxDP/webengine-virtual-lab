# WebEngineTS-Agent

Керування браузером і консольна утиліта, які дають ШІ-асистентові (або скриптові) змогу запустити
сценарій WebEngineTS і прочитати, що сталося: логи, помилки, дерево сцени, пам'ять і знімки екрана.

Інструмент працює через доступний лише для читання Runtime Bridge рушія
(`globalThis.__webengine_bridge__`), до якого звертається через Playwright `page.evaluate`.
Єдиний відкритий порт — статичний сервер на `127.0.0.1`.

## Налаштування

У монорепозиторії Agent уже лежить поруч із рушієм. Команди виконуються з кореня репозиторію:

```
cd WebEngineTS-Agent && npm install
cd ../WebEngineTS && npm install && npm run build && npm run release:local   # кладе engine/WebEngineTS.standalone.js і .d.ts в Agent
cd ../virtual-lab/e2e && npm ci                                           # Playwright (береться звідси, див. нижче)
cd ../.. && cp WebEngineTS-Agent/.mcp.example.json ./.mcp.json            # коренева конфігурація для MCP-клієнтів
```

Потрібні Node 22.2+, Microsoft Edge (або `WETOOLS_BROWSER_PATH=<exe на базі Chromium>`; без Edge береться власний
Chromium від Playwright, `WETOOLS_BROWSER_CHANNEL=none` пропускає Edge, інше значення задає канал Playwright) і встановлений
Playwright. Playwright береться з `virtual-lab/e2e` (як і в скриптах самоперевірки рушія); інше місце
задають через `PLAYWRIGHT_E2E_DIR`. Для пакування *теки* сценарію потрібен `../ScenarioCreator`
(або `WETOOLS_SCENARIO_CREATOR`). Інструмент `api_lookup` читає `../WebEngineTS/docs/ai/api.json`
(його створює `npm run docs:ai` у рушії; шлях можна змінити через `WETOOLS_API_JSON`).
Якщо немає збірки рушія, Playwright чи браузера, інструмент відповідає `launch-failed` і каже, що встановити.

## scenario-run

```
node bin/scenario-run.mjs <тека|zip|url> [--frames N] [--shots 0,119] [--json r.json] [--timeout ms] [--gpu] [--full]
```

| Прапорець | Значення |
|---|---|
| `--frames N` | скільки кадрів рушія виконати після першого (типово 60) |
| `--full` | повний звіт (стеки всіх логів, усе дерево); типово — стислий |
| `--shots i,j` | індекси кадрів (0 — перший, менше за N); зберігаються як `<сценарій>-shot-<i>.png` поруч із `--json` або в `./out` |
| `--json файл` | записати звіт у файл; без нього звіт друкується |
| `--timeout ms` | ліміт кожного очікування: завантаження, перший кадр, кадри (типово 60000) |
| `--gpu` | Edge із вікном на справжньому GPU замість програмного рендерингу без вікна |

Коди виходу: `0` — чисто, `1` — сценарій видав помилку або вичерпав час, `2` — збій інструмента, запуску
чи шляху (тоді тіло містить лише `{tool, version, status, errors}`).

Звіт (`src/types.d.ts`): `status` (`ok` / `error` / `timeout`), `build` (відбиток збірки рушія), `timings`,
`logs`, `errors` (логи `error` та `exception`, а також помилка завантаження зі стеком), `tree`, `memory`,
`shots`. Сценарій, що кидає виняток в `awake`, ZIP без маніфеста, будь-який `console.error` і будь-який
необроблений виняток дають `status: "error"`. Сценарій, що не завантажується або не малює жодного кадру,
дає `status: "timeout"` із логами, зібраними до цього моменту, а також `phase`
(`launch` / `load` / `first-frame` / `frames`), `framesRun`, `reason` і `hint`. `reason: "stalled"`: сторінка
15 с нічого не відповідала (`update`, що не повертається), тож браузер убито, а сесію втрачено.
`reason: "too-slow"`: кадри йдуть, але надто повільно; сесія лишається відкритою. Очікування `n` кадрів може
тривати `timeout x max(1, n/60)` (не більше 10 таймаутів).

Браузер працює у власному тимчасовому профілі (`wetools-profile-<pid>-*` у тимчасовій теці), який видаляється
під час закриття. SIGINT, SIGTERM, SIGHUP і закритий stdin одразу вбивають браузер; профіль, лишений
жорстко вбитим процесом, разом із браузером прибирає наступний запуск. Сесію без викликів закривають через
10 хвилин.

## webengine-mcp і wetools

Та сама `Session` як stdio MCP-сервер (`bin/webengine-mcp.mjs`, ідентифікатор сервера `webengine`) і як CLI
(`bin/wetools.mjs`): `scenario_build`, `scenario_open`, `scenario_run`, `scene_tree`, `query`, `inspect`, `logs`,
`screenshot`, `memory`, `visible`, `wait_frames`, `api_lookup`, `get_guide`, `report_gap` (чернетка опису прогалини у файлі), `batch`, `session_close`. Ці основні інструменти запускають і
спостерігають, але ніколи не змінюють запущений сценарій. `--caps control` (або `WETOOLS_CAPS=control`) додає `pause`, `resume`, `step`, `seed`, `input` і `click` для детермінованого керування, а також `record`, `replay` і `replay_to_test` (сеанс гри як файл для відтворення, потім як тест) та `capture_frames` (пронумеровані PNG зупиненої сцени і рядок для ffmpeg); `--caps test` додає `explore` (випадкова гра, що знаходить винятки, NaN і помилки lint та зберігає відтворення), `scenario_test` (запускає `tests/*.ts` сценарію, збої з `tests/File.ts:line`; `include:"failing"`, `names`) і `scenario_lint` (статичні й живі правила сцени зі стабільними ідентифікаторами), а також `screenshot_compare` (звіряє сцену з еталонним зображенням у `tests/__golden__/`, піксельна різниця рахується на сторінці); `visible {why}` пояснює, чому об'єкт не видно; `--caps profile` додає `profile` (стисле зведення часу кадрів) і `perf_check` (перевірка за базовими значеннями: виклики малювання, трикутники, текстури, VRAM, час кадрів); `--caps mutate` додає `mutate` (змінює живу сцену; типово вимкнено); `screenshot` приймає `camera`, `object` і розмір для малого знімка одного об'єкта. `scene_tree`/`query`/`inspect` приймають refs, `format:"text"` і `file`; помилки містять `source {file,line,col}`; результати `api_lookup` мають `signature` і `knownIssue`. Щоб підключити сервер до клієнта, скопіюйте
`.mcp.example.json` у кореневий `.mcp.json`. `src` обмежений дозволеними коренями (типово — тека, що містить
цей репозиторій; `--root`, `WETOOLS_ROOTS`) або URL з `http(s)`. Сервер також віддає AI-документацію рушія як MCP-ресурси (`webengine://docs/...`) і шість підказок для завдань (`write-scenario`, `debug-invisible`, `frame-spike`, `leak-after-reload`, `write-test`, `play-test`). Інструменти мають MCP-анотації, а на помилку в назві аргумента, значення переліку чи ключа відповідають найближчою правильною назвою. Схеми, помилки й приклади:
[docs/tools.uk.md](docs/tools.uk.md). Перевірені запуски з Claude Code та opencode: `docs/transcripts/`.

`wetools doctor` перевіряє встановлення (збірку рушія та її версію, Playwright, браузер, ScenarioCreator, `api.json`) і друкує
по одному рядку виправлення на кожну помилку; код виходу 1, якщо бракує рушія, Playwright чи браузера (`--no-launch` пропускає запуск браузера).

Робочий процес P3: `scenario_lint`, потім `scenario_open` / `scenario_run`, `record` / `replay` (`replay_to_test`), `screenshot_compare` / `perf_check`, а `scenario_test` наприкінці.

`wetools` завершується з кодом 1, коли інструмент сценарію повідомляє статус, відмінний від ok, або не пройдено перевірку (`replay` diverged, `perf_check` / `screenshot_compare` / `scenario_test` не pass, `scenario_lint` із помилкою). Кожен виклик `wetools` — окремий процес: послідовність зі станом (`record` start, дії, stop; `screenshot_compare` після підготовки) виконується через `wetools batch` (рядки JSON на stdin, одна сесія), а не через MCP-інструмент `batch`, який відхиляє `record`, `replay` і `perf_check`. `perf_check` і `screenshot_compare` тривають 10-60 с. `wetools batch` зупиняється на першому збої (`--keep-going`, щоб продовжити).
Числа й булеві значення можна надсилати рядками (`"60"`, `"true"`). Тека, що не змінилася з останнього build/open/run, повторно не пакується.

Змінні середовища: `WETOOLS_SCENARIO_CREATOR`, `WETOOLS_BROWSER_PATH`, `WETOOLS_BROWSER=0` (для тестів),
`WETOOLS_ROOTS`, `WETOOLS_CAPS`, `WETOOLS_BROWSER_CHANNEL`, `WETOOLS_API_JSON` (типово `../WebEngineTS/docs/ai/api.json`), `WETOOLS_IDLE_MS` (закриття за бездіяльності, типово 600000, 0 — вимкнено),
`WETOOLS_STALL_MS` (поріг зависання, типово 15000).

## Session API

```js
import { createSession } from "webengine-agent";
const session = await createSession({ gpu: false, timeoutMs: 60000 });
await session.load("шлях/до/сценарію");   // { ok, value: LoadInfo } | { ok: false, code, message, stack? }
await session.frames(30);
await session.bridge("tree", { depth: 2 });
const png = await session.screenshot();         // PNG; screenshot("jpeg") — JPEG
session.lost;                       // true, коли браузер зник
await session.close();
```

Помилки `load` мають коди `not-found`, `no-manifest`, `load-error`, `timeout`, `launch-failed`.
`createSession` кидає `AgentError` (`code: "launch-failed"`), якщо немає збірки рушія, Playwright чи браузера.

## Безпека

`src` вважається недовіреним: шлях, ZIP або URL `http(s)` (його завантажує Node, ліміт 512 МБ).
**URL з `http(s)` може вказувати на localhost і внутрішні хости** (адреси не фільтруються), тому запускайте
інструменти лише там, де це прийнятно. Дочірні процеси отримують масив аргументів, а не рядок для оболонки,
тож спецсимволи в шляху лишаються буквальними. Статичний сервер слухає лише `127.0.0.1` і відхиляє
запити з іншим заголовком `Host`.

## Час до першого кадру: програмний GL чи GPU

Виміряно 2026-12-05 для сценарію Kepler (ZIP, полотно 1280x720, Edge, Windows 11), автономна збірка рушія,
`scripts/measure-first-frame.mjs`, по два запуски:

| Режим | Запуск браузера | Від завантаження до першого кадру (рушій) | Від відкриття сторінки до першого кадру |
|---|---|---|---|
| Програмний GL (без вікна, SwiftShader) | 0,4 - 0,8 с | 0,64 - 0,85 с | 2,3 - 3,2 с |
| `--gpu` (з вікном, справжній GPU) | 0,4 - 1,0 с | 0,86 с | 1,4 - 1,5 с |

Програмний GL значно швидший за поріг у ~15 с, тому **типовим лишається програмний рендеринг**, а `--gpu`
вмикають за потреби. Різниця видна при виконанні кадрів: 120 кадрів Kepler займають близько 25 с
програмно проти близько 6 с із `--gpu`. Для довгих `--frames` краще `--gpu` або менше кадрів.

## Тести

```
npm test                    # node --test; потрібні Edge, Playwright і збірка рушія
WETOOLS_BROWSER=0 npm test  # пропускає тести з реальним браузером
```

Тести Kepler додатково потребують `ScenarioCreator/Scenarios/Kepler` і ScenarioCreator із
`build-package.mjs --dir/--out`; без Kepler вони пропускаються. У CI (`.github/workflows/webengine-agent-ci.yml`)
працює лише `WETOOLS_BROWSER=0 npm test`.
