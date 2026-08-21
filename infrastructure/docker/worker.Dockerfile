FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @wonder/wondernest-worker build
FROM node:22-alpine
RUN addgroup -S wonder && adduser -S wonder -G wonder
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/wondernest-worker/package.json ./apps/wondernest-worker/package.json
COPY --from=build /app/apps/wondernest-worker/node_modules ./apps/wondernest-worker/node_modules
COPY --from=build /app/apps/wondernest-worker/dist ./apps/wondernest-worker/dist
USER wonder

CMD ["node","apps/wondernest-worker/dist/bootstrap.cjs"]
