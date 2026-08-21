import { Pool } from 'pg';

const url = process.env.WONDER_DATABASE_URL;
if (!url) throw new Error('WONDER_DATABASE_URL required');
const pool = new Pool({ connectionString: url });
const result = await pool.query('SELECT * FROM platform.migration_registry ORDER BY migration_id');
process.stdout.write(`${JSON.stringify(result.rows, null, 2)}\n`);
await pool.end();
