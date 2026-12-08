# syntax=docker/dockerfile:1.7
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY apps apps
RUN pnpm --filter @rayza-flow/core build \
 && pnpm --filter @rayza-flow/server build \
 && pnpm --filter @rayza-flow/web build \
 && pnpm deploy --filter @rayza-flow/server --prod --legacy /out \
 && cp -r apps/server/dist apps/server/drizzle /out/ \
 && cp -r apps/web/dist /out/web

FROM node:22-alpine AS runtime
ENV NODE_ENV=production WEB_DIST=/app/web PORT=4000
WORKDIR /app
COPY --from=build /out /app
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s CMD wget -qO- http://127.0.0.1:4000/health/live || exit 1
# Role is the first argument: api | worker | all
ENTRYPOINT ["node", "dist/main.js"]
CMD ["all"]
