FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY package*.json ./
COPY apps/client/package.json apps/client/
COPY apps/server/package.json apps/server/
COPY packages/game-core/package.json packages/game-core/
COPY packages/game-content/package.json packages/game-content/
COPY packages/protocol/package.json packages/protocol/

FROM base AS build
RUN npm ci
COPY . .
RUN npm run build

FROM base AS migrations
RUN npm ci -w @game/server
COPY apps/server/drizzle.config.ts apps/server/
COPY apps/server/src/database/migrations apps/server/src/database/migrations
USER node
CMD ["npm", "run", "db:migrate"]

FROM base
ENV NODE_ENV=production
RUN npm ci --omit=dev -w @game/server
COPY --from=build /app/apps/client/dist apps/client/dist
COPY apps/server/src apps/server/src
COPY packages packages
USER node
EXPOSE 2567
CMD ["node", "apps/server/src/main.ts"]
