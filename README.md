# AFTERLIGHT: STREET RACING

Браузерные 3D-гонки до четырёх игроков. [Правила игры](docs/GDD.md) · [Архитектура](docs/ARCHITECTURE.md) · [Навигация для агента](AGENTS.md).

## Технологический стек

- **Язык и монорепозиторий:** TypeScript 6, ES-модули (ESM), Node.js 24, npm Workspaces (`apps/*` и `packages/*`).
- **Браузерный клиент (`@game/client`):** HTML/CSS и TypeScript, Vite 8 для разработки и сборки. В зависимостях предусмотрен Babylon.js 9 (`@babylonjs/core`, `@babylonjs/gui`, `@babylonjs/loaders`) для 3D-рендеринга, интерфейса и загрузки моделей.
- **Сервер (`@game/server`):** Colyseus 0.18 (`@colyseus/core`) для комнат, Express 5 для раздачи собранного клиента.
- **Сеть и протокол (`@game/protocol`):** WebSocket через `@colyseus/ws-transport`, браузерный `@colyseus/sdk`, `@colyseus/schema` 5 для синхронизации состояния, общие типы и валидаторы сообщений на TypeScript.
- **Физика и контент:** Rapier 3D (`@dimforge/rapier3d-compat` 0.21, WebAssembly) в `@game/core`; декларативные конфигурации машин, трасс, режимов и покрытий в `@game/content`.
- **Хранение данных:** PostgreSQL 17 опционально запускается через Docker Compose; драйвер `pg` 8 добавлен в зависимости сервера. Подключение к БД пока не реализовано, лобби работает без неё.
- **Разработка и качество кода:** `concurrently` для совместного запуска клиента и сервера, `node --watch` для перезапуска сервера, `tsc` и пакеты `@types` для проверки типов, ESLint (`@eslint/js`, `typescript-eslint`) и Prettier.
- **Тестирование:** Vitest для проверок контента и интеграционных тестов; Playwright с Chromium для браузерных E2E-тестов.
- **Контейнеры:** Docker с многоэтапной сборкой на `node:24-bookworm-slim`, Docker Compose для запуска игры и опциональной БД.

## Запуск

Из корня на Node.js 24: `npm ci` → `npm run dev` → [localhost:5173](http://localhost:5173). Сервер слушает `:2567`; для смены порта скопируй `.env.example` в `.env` и задай `PORT`. Лобби работает без БД.

Для одиночной игры достаточно запустить `npm run dev -w @game/client`. «Свободная езда» открывает портовый полигон, а «Заезд на время» запускает два круга Bay Circuit на Mazda MX-5 NA. После результатов можно продолжить езду по Bay Circuit и начать новый заезд клавишей E рядом со стартом.

Для онлайн-заезда запусти клиент и сервер командой `npm run dev`. Введи имя, создай комнату и скопируй её код. Друзья вводят свои имена и тот же код, чтобы попасть в комнату. Когда хотя бы двое соберутся у стартовой арки, хост может начать заезд клавишей E. В комнате помещаются четыре игрока. Места, времена и штрафы приходят с сервера.

Управление — WASD или стрелки, ручник — Space, нитро — Shift, сброс — R. Esc ставит одиночную игру на паузу и открывает меню в онлайне.

- Проверки: `npm run lint`, `npm run typecheck`, `npm test` (Vitest).
- E2E: один раз `npx playwright install chromium --only-shell`, затем `npm run test:e2e` (Playwright). Переменная `E2E_OFFLINE=1` запускает сценарии одиночной игры с одним Vite. Тестовые порты настраиваются через `E2E_CLIENT_PORT` и `E2E_SERVER_PORT`.
- Сборка: `npm run build` проверяет типы и собирает клиент. `npm start` запускает сервер и раздаёт сборку на `:2567`.
- Docker: `docker compose up --build` — игра на `:2567`; `docker compose --profile db up --build` дополнительно запускает PostgreSQL.
