FROM node:22-bookworm-slim AS pnpm-base

ENV PNPM_HOME=/pnpm
ENV PATH=${PNPM_HOME}:${PATH}

WORKDIR /workspace

RUN corepack enable && corepack prepare pnpm@11.9.0 --activate

FROM pnpm-base AS build-dependencies

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/package.json
COPY frontend/admin/package.json frontend/admin/package.json
COPY frontend/customer/package.json frontend/customer/package.json
COPY frontend/global/package.json frontend/global/package.json

RUN pnpm install --frozen-lockfile --filter @pod/backend...

FROM build-dependencies AS backend-build

COPY . .

RUN pnpm --filter @pod/backend build

FROM pnpm-base AS production-dependencies

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json backend/package.json
COPY frontend/admin/package.json frontend/admin/package.json
COPY frontend/customer/package.json frontend/customer/package.json
COPY frontend/global/package.json frontend/global/package.json

RUN pnpm install --prod --frozen-lockfile --filter @pod/backend...

FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production
ENV PORT=4000

WORKDIR /app

COPY --from=production-dependencies --chown=node:node /workspace/node_modules ./node_modules
COPY --from=production-dependencies --chown=node:node /workspace/backend/node_modules ./backend/node_modules
COPY --from=production-dependencies --chown=node:node /workspace/backend/package.json ./backend/package.json
COPY --from=backend-build --chown=node:node /workspace/backend/dist/src ./backend/dist/src
COPY --from=backend-build --chown=node:node /workspace/backend/dist/core ./backend/dist/core
COPY --from=backend-build --chown=node:node /workspace/backend/dist/ecommerce ./backend/dist/ecommerce
COPY --from=backend-build --chown=node:node /workspace/backend/dist/identity ./backend/dist/identity
COPY --from=backend-build --chown=node:node /workspace/backend/dist/media-storage ./backend/dist/media-storage

USER node
WORKDIR /app/backend

EXPOSE 4000

CMD ["node", "dist/src/main.js"]
