import { createRequire } from 'node:module';

const require = createRequire(new URL('../../packages/database/package.json', import.meta.url));
const pg = require('pg');

const adminUrl = process.env.WONDER_DATABASE_ADMIN_URL;
const appPassword = process.env.WONDER_APP_DATABASE_PASSWORD;
if (!adminUrl || !appPassword) throw new Error('Database access configuration is incomplete.');

const client = new pg.Client({ connectionString: adminUrl });
await client.connect();
try {
  const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname='wonder_app'");
  const statement = await client.query(
    role.rowCount
      ? "SELECT format('ALTER ROLE wonder_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', $1::text) AS sql"
      : "SELECT format('CREATE ROLE wonder_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', $1::text) AS sql",
    [appPassword]
  );
  await client.query(statement.rows[0].sql);
  await client.query('GRANT CONNECT ON DATABASE wonder TO wonder_app');

  const schemas = await client.query(
    "SELECT nspname FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname <> 'information_schema'"
  );
  for (const { nspname } of schemas.rows) {
    const identifier = `"${String(nspname).replaceAll('"', '""')}"`;
    await client.query(`GRANT USAGE ON SCHEMA ${identifier} TO wonder_app`);
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${identifier} TO wonder_app`);
    await client.query(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA ${identifier} TO wonder_app`);
    await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE wonder IN SCHEMA ${identifier} GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO wonder_app`);
    await client.query(`ALTER DEFAULT PRIVILEGES FOR ROLE wonder IN SCHEMA ${identifier} GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO wonder_app`);
  }
  process.stdout.write('Restricted database runtime role configured.\n');
} finally {
  await client.end();
}
