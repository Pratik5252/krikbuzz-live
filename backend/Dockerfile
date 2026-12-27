# The API image. Build from the repository root (the pnpm workspace):
#   docker build -f backend/Dockerfile .
# Only the backend's packages are installed; the frontend is never part of it.

FROM node:22-slim AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/

# Every backend dependency, dev tools included, to compile TypeScript.
FROM base AS build
RUN pnpm install --frozen-lockfile --filter backend
COPY backend/ backend/
RUN pnpm --filter backend build

# Runtime dependencies only.
FROM base AS prod-deps
RUN pnpm install --frozen-lockfile --filter backend --prod

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=prod-deps /app/backend/node_modules ./backend/node_modules
COPY --from=build /app/backend/dist ./backend/dist
COPY backend/package.json backend/
WORKDIR /app/backend
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
