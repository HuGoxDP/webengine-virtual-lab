# Розробка

Для студентської команди, що продовжує проєкт. Розгортання — у [BUILD.md](BUILD.md).

## Як влаштований монорепозиторій

Дані течуть в один бік: **рушій → пакет (tarball) → споживачі**. Рушій (`WebEngineTS/`) не
імпортує нічого зі споживачів: сценарії, редактор і бенчмарки в ньому не живуть.
Споживачі — `ScenarioCreator`, `virtual-lab/frontend`, `WebEngineTSEditor/app`.
Вони залежать від `file:WebEngineTS-0.1.0.tgz` (файл у `.gitignore`, створюється командою
`release:local`). Змінили рушій — запустіть `npm run release:local` знову.
Docker-образи збирають рушій із джерел самі, окремо готувати tarball для них не треба.

## Налаштування середовища

Потрібні Node.js (20+; 22+ для скриптів самоперевірки) і npm. Команди по порядку:

```bash
cd WebEngineTS && npm install && npm run release:local -- --no-install   # збирає рушій, кладе tarball у кожного споживача
cd ScenarioCreator && npm ci && npm test
cd virtual-lab/backend && npm ci && npm run test:unit
cd virtual-lab/frontend && npm ci && npx ng test --no-watch
cd virtual-lab/e2e && npm ci        # потрібно для кореневих скриптових тестів
cd virtual-lab && npm run test:scripts
cd WebEngineTSEditor/app && npm ci && npm run build
```

(Кожен рядок виконується з кореня репозиторію.) Команди рушія: `npm run typecheck`,
`npm test` (vitest, близько 3200 тестів і `node --test scripts/test/*.test.mjs`), `npm run build`, `npm run docs` (typedoc).

## Тести

| Проєкт | Команда | Результат на момент передачі |
|---|---|---|
| WebEngineTS | `npm test` (також `npm run typecheck`) | 3366 пройшло |
| ScenarioCreator | `npm test` | 46/46 |
| virtual-lab/backend | `npm run test:unit` | 368/368 |
| virtual-lab/frontend | `npx ng test --no-watch` | 770/770 |
| virtual-lab (скрипти) | `npm run test:scripts` | 488 пройшло, 1 пропущено |
| WebEngineTSEditor/app | `npm run build` | збирається |
| WebEngineTS-Agent | `WETOOLS_BROWSER=0 npm test` (без браузера) | 509 пройшло, 1 пропущено |
| Чистий клон, Docker | `cd virtual-lab && npm run selfhost-check -- --lock <dir> --editor` | 13/13: збирання, health, редактор, бекап, відновлення, e2e smoke 7/7 |

Не запускалися під час передачі: повний e2e-набір Playwright (`virtual-lab/e2e`)
та інтеграційні тести бекенда з PostgreSQL — обидва потребують працюючого стека.

## CI

У `.github/workflows/`:

- `webengine-ci.yml` — перевірки рушія (зміни в `WebEngineTS/**`)
- `webengine-release.yml` — випуск за тегом `v*.*.*`
- `webengine-agent-ci.yml` — тести ШІ-інструментів (`WebEngineTS-Agent/**`): `npm ci` і `WETOOLS_BROWSER=0 npm test`, без браузера
- `scenariocreator-ci.yml`, `editor-ci.yml`, `virtual-lab-ci.yml` — перевірки відповідних проєктів;
  вони також запускаються при змінах у `WebEngineTS/**`, бо збирають рушій із джерел.

Усі Linux-завдання закріплені на `ubuntu-24.04` (Playwright 1.56 не підтримує новіші образи), а Node для
всіх завдань — 22: на 20 `node --test` не розгортає glob, а тести адмінки залежать від Node 22+.
Крок `nginx -t` у `virtual-lab-ci.yml` сам створює те, що в образі готують скрипти запуску:
`https-redirect.conf`, `lti-pick.conf` і самопідписаний сертифікат. Тести бекенда отримують
`ARCHIVE_ROOT`/`PREVIEW_ROOT` у тимчасовій теці (за замовчуванням `/srv/...` недоступні runner-у).
На Linux регістр імен важливий: пакет рушія лежить у `node_modules/WebEngineTS`.

## Плани й задачі

- [planning/PLAN.md](../planning/PLAN.md) — єдиний план для всіх проєктів; містить лише відкриті пункти.
- `planning/tasks/` — по картці на задачу (що прочитати, кроки, тести, критерії). Беріть задачу з її картки.
- [planning/ROADMAP.md](../planning/ROADMAP.md) — дорожня карта.
- [planning/CHANGELOG.md](../planning/CHANGELOG.md) — журнал виконаного; зроблене видаляють із плану
  і записують сюди. Релізні нотатки рушія — `WebEngineTS/CHANGELOG.md`.
- `planning/code-foundations/` — робочі нотатки до виконаних задач.

## Прогалини рушія

Якщо споживачеві чогось не вистачає в рушії, **не обходьте це мовчки**. Спершу перевірте на
поточній збірці (список часто застарілий), потім додайте рядок у
[planning/ENGINE-GAPS.md](../planning/ENGINE-GAPS.md) і повний опис (докази, що зачеплено,
обхідний шлях) у файл проєкту, який це знайшов.

## CLAUDE.md

У кожній теці є `CLAUDE.md` — інструкції для ШІ-асистента. Для людей вони необов'язкові
і їх можна ігнорувати.
