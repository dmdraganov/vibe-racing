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

- Код: `npm run lint`, `npm run typecheck`, `npm test`.
- Сборка клиента с проверкой типов: `npm run build`.
- E2E: один раз `npx playwright install chromium --only-shell`.
- Быстрая проверка: `npm run test:e2e:smoke`. Полная регрессия: `npm run test:e2e`.
- Docker: `docker compose up --build` (порт 2567), с PostgreSQL — `docker compose --profile db up --build`.

[Отдельные сценарии, приёмка и замеры](tests/README.md)

## Технологический стек

TypeScript, npm Workspaces, Vite, Babylon.js, Colyseus, Express и Rapier. Версии — в `package-lock.json`.
