# Сервер · `@game/server`

## Структура `src`

- `main.ts` — запуск, `app.config.ts` — конфигурация сервера.
- `rooms` — комнаты Colyseus: `lobby.room.ts` — лобби, `race.room.ts` — заезд.
- `modules/auth` — авторизация, `modules/players` — профили.
- `modules/matches` — история заездов, `modules/leaderboard` — рейтинги.
- `database` — доступ к PostgreSQL. Лобби должно работать без БД.

## Онлайн-заезд

- При входе проверяй `settings.contentVersion` и лимит `settings.maxPlayers`.
- Проверяй формат команд через `@game/protocol`, затем порядок `seq`, частоту и допустимость действия в текущем состоянии комнаты.
- Хост лишь запрашивает старт. Сервер определяет состав, старт, погоду и время суток. Движение, ворота, штрафы и результат рассчитывай на `@game/core`.
- В P1 начисляй награду однократно для пары `raceId` и `playerId`.
