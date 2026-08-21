import { loadConfig } from '@wonder/configuration';
import { createLogger } from '@wonder/observability';
import { createWonderNestApp } from './app.js';

const config = loadConfig();
const log = createLogger('wondernest-api', config.logLevel);
const { app, database } = createWonderNestApp({ config });
const server = app.listen(config.http.port, config.http.host, () =>
  log.info({ port: config.http.port }, 'API started')
);

const stop = (): void => {
  server.close(() => void database.close().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
