# WebEngine Virtual Lab

Платформа віртуальних лабораторних робіт з 3D-сценаріями, що працюють у браузері.
Студенти відкривають сценарії в каталозі (також із Moodle через LTI 1.3), викладачі та
автори публікують їх через адмінку й API. Репозиторій містить усе потрібне: 3D-рушій
WebGL на TypeScript з Unity-подібним API, саму платформу (бекенд, фронтенд, база
даних, nginx, резервні копії), графічний редактор сценаріїв, готові сценарії та
інструменти їх збирання.

## Структура репозиторію

| Тека | Що це |
|---|---|
| `WebEngineTS/` | 3D-рушій (TypeScript, WebGL) і його документація |
| `virtual-lab/` | Платформа, якою користуються студенти: Express-бекенд, Angular-фронтенд, nginx, PostgreSQL, бекапи, LTI 1.3. **Це продакшен-стек Docker** |
| `WebEngineTSEditor/` | Редактор сценаріїв (Angular), доступний за адресою `/editor/` |
| `ScenarioCreator/` | Вміст сценаріїв і збирач ZIP-архівів |
| `WebEngineTS-Benchmarks/` | Набір для вимірювання продуктивності рушія |
| `WebEngineTS-Agent/` | Інструменти для ШІ-асистентів: запуск сценарію й читання логів, дерева сцени та знімків екрана |
| `planning/` | Плани, дорожня карта, картки задач, журнал змін, реєстр прогалин рушія |
| `.github/workflows/` | CI (перевірки та випуск) |
| `docs/` | Гайди зі збирання та розробки |

## Швидкий старт (продакшен)

Потрібні Docker Engine 24+ з Compose v2 і 2 ГБ RAM (4 ГБ бажано для збирання).

```bash
git clone https://github.com/HuGoxDP/webengine-virtual-lab.git
cd webengine-virtual-lab/virtual-lab
cp .env.example .env        # задайте DB_PASSWORD і ADMIN_TOKEN (openssl rand -hex 32)
docker compose up -d --build
curl http://localhost:8044/api/health
docker compose --profile seed run --rm seed   # наповнити порожній каталог
```

Перша збірка триває кілька хвилин. Платформа буде на `http://localhost:8044`.
Детально, з HTTPS, редактором і оновленням: [docs/BUILD.md](docs/BUILD.md).

## Інструменти для ШІ-асистентів

`WebEngineTS-Agent/` дає асистентові (Claude Code, opencode, Codex) змогу зібрати й запустити сценарій у
браузері без вікна та прочитати логи, помилки, дерево сцени, пам'ять і знімки екрана: консольна утиліта
`scenario-run`, MCP-сервер `webengine-mcp` і CLI `wetools`. Рушій для цього має `Debug` і `RuntimeBridge`
(лише читання), а довідники API лежать у `WebEngineTS/docs/ai/`. Налаштування й команди:
[WebEngineTS-Agent/README.uk.md](WebEngineTS-Agent/README.uk.md), опис інструментів:
[WebEngineTS-Agent/docs/tools.uk.md](WebEngineTS-Agent/docs/tools.uk.md).

## Документація

- [docs/BUILD.md](docs/BUILD.md) — збирання та розгортання
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) — розробка, тести, CI
- [virtual-lab/docs/self-host.md](virtual-lab/docs/self-host.md) — повна інструкція для адміністратора (HTTPS, LTI, оновлення)
- [virtual-lab/docs/backup-restore.md](virtual-lab/docs/backup-restore.md) — резервні копії та відновлення
- [planning/PLAN.md](planning/PLAN.md) — поточний план робіт
- [planning/ROADMAP.md](planning/ROADMAP.md) — дорожня карта
- [planning/CHANGELOG.md](planning/CHANGELOG.md) — журнал змін

## Історія розробки

Цей репозиторій — знімок п'яти колишніх репозиторіїв із повною історією комітів, які
лишаються публічними: [WebEngineTS](https://github.com/HuGoxDP/WebEngineTS),
[virtual-lab](https://github.com/HuGoxDP/virtual-lab),
[WebEngineTSEditor](https://github.com/HuGoxDP/WebEngineTSEditor),
[ScenarioCreator](https://github.com/HuGoxDP/ScenarioCreator),
[WebEngineTS-Benchmarks](https://github.com/HuGoxDP/WebEngineTS-Benchmarks);
плани — у [WebEngineClaude-shared](https://github.com/HuGoxDP/WebEngineClaude-shared)
(тепер тека `planning/`). Назва `HuGoxDP/webengine-virtual-lab` тимчасова: університет
робить власний форк.

## Секрети

Файл `.env` містить паролі й токени. **Не комітьте його**; значення
`change-me-before-deploying` із шаблону `.env.example` залишати не можна.
