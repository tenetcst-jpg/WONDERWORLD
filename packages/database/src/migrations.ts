import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

export async function migrate(url: string): Promise<void> {
  const directory = join(dirname(fileURLToPath(import.meta.url)), 'migrations');
  const pool = new Pool({ connectionString: url, max: 1 });
  const client = await pool.connect();
  try {
    const registry = await client.query<{ registry: string | null }>(
      "SELECT to_regclass('platform.migration_registry')::text AS registry"
    );
    if (!registry.rows[0]?.registry) {
      await client.query('CREATE SCHEMA IF NOT EXISTS platform');
      await client.query(
        'CREATE TABLE IF NOT EXISTS platform.migration_registry(migration_id text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())'
      );
    }
    const files = (await readdir(directory))
      .filter((file) => /^\d{4}_[a-z0-9_]+\.sql$/.test(file))
      .sort();
    for (const file of files) {
      const id = file.slice(0, -4);
      const sql = await readFile(join(directory, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const existing = await client.query<{ checksum: string }>(
        'SELECT checksum FROM platform.migration_registry WHERE migration_id=$1',
        [id]
      );
      if (existing.rowCount) {
        if (existing.rows[0]?.checksum !== checksum) throw new Error(`Migration checksum changed: ${id}`);
        continue;
      }
      await client.query('BEGIN');
      try {
        const simpleQuery = client.query.bind(client) as unknown as (
          config: { text: string; queryMode: 'simple' }
        ) => Promise<unknown>;
        await simpleQuery({ text: sql, queryMode: 'simple' });
        await client.query(
          'INSERT INTO platform.migration_registry(migration_id,checksum)VALUES($1,$2)',
          [id, checksum]
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration failed: ${id}`, { cause: error });
      }
    }
  } finally {
    client.release();
    await pool.end();
  }
}
