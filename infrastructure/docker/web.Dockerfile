FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @wonder/wondernest-web build
FROM nginx:1.29-alpine
COPY --from=build /app/apps/wondernest-web/dist /usr/share/nginx/html
COPY infrastructure/docker/nginx-app.conf /etc/nginx/conf.d/default.conf
RUN chmod -R a+rX /usr/share/nginx/html
