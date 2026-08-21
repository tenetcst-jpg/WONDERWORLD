FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @wonder/wondernest-api build
FROM node:22-alpine
RUN addgroup -S wonder && adduser -S wonder -G wonder
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/wondernest-api/package.json ./apps/wondernest-api/package.json
COPY --from=build /app/apps/wondernest-api/node_modules ./apps/wondernest-api/node_modules
COPY --from=build /app/apps/wondernest-api/dist ./apps/wondernest-api/dist
RUN mkdir -p /data/media && chown -R wonder:wonder /data/media
USER wonder
EXPOSE 4000
CMD ["node","apps/wondernest-api/dist/bootstrap.cjs"]
