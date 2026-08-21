FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @wonder/emergency-control build
FROM node:22-alpine
RUN addgroup -S wonder && adduser -S wonder -G wonder
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/emergency-control/package.json ./apps/emergency-control/package.json
COPY --from=build /app/apps/emergency-control/node_modules ./apps/emergency-control/node_modules
COPY --from=build /app/apps/emergency-control/dist ./apps/emergency-control/dist
USER wonder
EXPOSE 4100
CMD ["node","apps/emergency-control/dist/bootstrap.js"]
