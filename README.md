# AFTERLIGHT: STREET RACING

Браузерные 3D-гонки до четырёх игроков. [Концепция](docs/CONCEPT.md) · [Прогресс](docs/PROGRESS.md) · [План](docs/PLAN.md) · [Правила](docs/GDD.md) · [Баланс](docs/BALANCE.md) · [Графика](docs/ART_DIRECTION.md) · [Архитектура](docs/ARCHITECTURE.md)

## Запуск

Node.js 24. В корне выполни `npm ci`, затем `npm run dev`. Открой [localhost:5173](http://localhost:5173). Сервер — `:2567`; другой `PORT` задай в `.env` по образцу `.env.example`. База данных пока не нужна.

**Управление:** WASD или стрелки, Space — ручник, Shift — нитро, R — сброс, E — старт у арки, Esc — меню и одиночная пауза. В меню доступны пять машин, графика и звук. Настройки сохраняются в браузере, выбор машины — до перезагрузки.

### Одиночная игра

Без сервера: `npm run dev -w @game/client`. «Свободная езда» начинается у арки Bay Circuit (клетчатый флаг на карте), «Заезд на время» сразу запускает два круга. «Продолжить езду» возвращает к арке.

### Онлайн с друзьями

Выполни `npm run build`, затем `npm start`. В локальной сети открой `http://<адрес компьютера с игрой>:2567`, для интернета нужен общий адрес с WebSocket. Введи имя, создай комнату и отправь друзьям **адрес и код**. Хост нажимает E у арки, когда рядом есть ещё хотя бы один игрок.

## Проверки и сборка

- Код: `npm run lint`, `npm run typecheck`, `npm test`. Сборка клиента с проверкой типов: `npm run build`.
- Docker: `docker compose up --build` (порт 2567), с PostgreSQL — `docker compose --profile db up --build`.
- E2E: один раз `npx playwright install chromium --only-shell`. Порты: `E2E_CLIENT_PORT`, `E2E_SERVER_PORT`. Быстрая проверка — `npm run test:e2e:smoke`, регрессия — `npm run test:e2e`.
- Один сценарий: `npm run test:e2e -- online-race -g "мини-карты"`. Повтор ошибок: `--last-failed`, последовательный запуск: `--workers=1`, без сервера: `E2E_OFFLINE=1 npm run test:e2e`.

### Приёмка и замеры

[Сценарии](docs/GDD.md#11-приёмка-p0) · [Визуальные критерии](docs/ART_DIRECTION.md#проверка-в-игре) · [Цели FPS](docs/GDD.md#10-hud-и-производительность). Запиши в [прогресс](docs/PROGRESS.md) дату, сборку, условия и результат. В функциональных тестах ограничена отрисовка и ускорен сетевой повтор. **Не публикуй тестовый сервер с управляющими маршрутами.**

Наборы запускай отдельно. HTML — `playwright-report/`, JSON — `test-results/` (подкаталоги `visual`, `perf`, `soak`, `acceptance`, `reference` перезаписываются). Примеры для POSIX; `E2E_QUALITY=low|medium|high` выбирает качество.

- `npm run test:e2e:acceptance` — пять районов и 36 сетевых сценариев в реальном времени. Фильтры: `E2E_OFFLINE=1 npm run test:e2e:acceptance -- world-acceptance` или `npm run test:e2e:acceptance -- room-acceptance -g "finished-host"`.
- `E2E_BAY_GPU=1 npm run test:e2e:visual` — графика и HUD на GPU. Полная отрисовка повтора: `E2E_OFFLINE=1 E2E_LIGHTING=1 npm run test:e2e -- bay-circuit`. Подмена погоды и времени только визуальная.
- `E2E_OFFLINE=1 E2E_AUDIO_SAMPLE=1 npm run test:e2e -- audio.spec.ts --output=test-results/audio` — `driving-mix.wav` (20 с). На фоне музыки проверь отсчёт, разгон, дождь, занос, удар, нитро и финиш. Повтори в игре с изменением громкости.
- `npm run test:e2e:perf` — сборка, смена режимов, загрузка и FPS. Установи Chrome, Edge (`E2E_EDGE_PATH` для своего пути) и Firefox (`npx playwright install firefox`). Для 10 минут движения: `E2E_SOAK=1 E2E_QUALITY=medium npm run test:e2e:perf -- --project=chrome production.spec`. Не меняй вкладку; после сна компьютера повтори замер.
- Прямая: `E2E_OFFLINE=1 E2E_BAY_GPU=1 E2E_BAY_REFERENCE=1 npm run test:e2e -- bay-reference`. Четыре машины в дождь: `E2E_FOUR_CARS=1 npm run test:e2e -- four-cars`. Для грозы в 22:00 добавь перед командой `E2E_NIGHT_STORM=1` (включая физику).
- Поездка без снимков: `E2E_OFFLINE=1 E2E_BAY_GPU=1 E2E_WORLD_FPS=1 npm run test:e2e:acceptance -- world-acceptance`. `E2E_WORLD_LIGHTING=1` меняет только картинку: до центра дождь, до порта ночь, иначе полдень.

Измеряй на GPU в реальном времени без фоновых тестов. Укажи CPU, GPU, ОС, браузер и версию, частоту дисплея, размеры окна и рендера, дополнительные клиенты. Сравни три качества при 1920×1080 в трёх браузерах. Для коротких сравнений бери медиану трёх прогонов (`--repeat-each=3`): FPS, p95/p99 интервала кадров в мс, число пауз свыше 50 мс. При холодной загрузке считай байты до меню и суммарно до движения, проверяй пропуски.

В длинном тесте `activeMs` — время движения, `elapsedMs` и `wallElapsedMs` — время по часам браузера и системы. Расхождение часов или пауза между кадрами свыше 5 с прерывают замер. На macOS можно поставить `caffeinate -i` перед `npm`. Отклик до `requestAnimationFrame` не включает вывод на экран, JS heap не охватывает всю память физики и GPU. Успешный сбор метрик сам по себе не подтверждает достижение целей.

## Технологический стек

TypeScript, npm Workspaces, Vite, Babylon.js, Colyseus, Express и Rapier. Версии — в `package-lock.json`.

## Инструменты для 3D-моделей

После `npm ci` проверь `npx --no-install gltf-transform --version` и наличие `eval`, `inspect`, `tx`, `export` в MCP. Вызови `inspect` в пустой сессии. При сбое проверь установку и перезапусти подключение. Для GLB доступен локальный CLI той же версии; не меняй её автоматически. Инструкция — [game-assets](.agents/skills/game-assets/SKILL.md).

## Context7 для Codex

После `npm ci` добавь [CONTEXT7_API_KEY](https://context7.com/dashboard?tab=settings) в корневой `.env`. Запусти Codex из корня, при запросе подтверди доверие и проверь `context7-local` через `/mcp`.
