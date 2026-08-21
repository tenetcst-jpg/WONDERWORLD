FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @wonder/media-worker build

FROM node:22-alpine
RUN addgroup -S wonder && adduser -S wonder -G wonder
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/media-worker/package.json ./apps/media-worker/package.json
COPY --from=build /app/apps/media-worker/node_modules ./apps/media-worker/node_modules
COPY --from=build /app/apps/media-worker/dist ./apps/media-worker/dist
RUN mkdir -p /data/media && chown -R wonder:wonder /data/media
USER wonder
CMD ["node","apps/media-worker/dist/bootstrap.cjs"]
