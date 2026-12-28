# Build from the repository root: docker build -f apps/api/Dockerfile .
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@resolveai/api..."
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter "@resolveai/api..." build \
  && pnpm --filter @resolveai/api --prod deploy --legacy /out

# One-shot job: applies the migrations, then exits.
FROM build AS migrate
WORKDIR /repo/apps/api
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s \
  CMD wget -qO /dev/null http://127.0.0.1:3000/api/health/live
CMD ["node", "dist/main.js"]
