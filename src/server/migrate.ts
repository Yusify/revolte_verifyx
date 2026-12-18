import { readdir, readFile } from 'node:fs/promises';
import { transaction } from './db';
import { digest } from './password';

export async function migrate() {
  await transaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(278601449)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const dir = new URL('../../db/migrations/', import.meta.url);
    for (const name of (await readdir(dir)).filter((name) => /^\d+_.*\.sql$/.test(name)).sort()) {
      const sql = await readFile(new URL(name, dir), 'utf8');
      const checksum = digest(sql);
      const applied = (
        await client.query<{ checksum: string }>(
          'SELECT checksum FROM schema_migrations WHERE name=$1',
          [name],
        )
      ).rows[0];
      if (applied) {
        if (applied.checksum !== checksum) throw new Error(`Applied migration changed: ${name}`);
        continue;
      }
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations(name,checksum) VALUES ($1,$2)', [
        name,
        checksum,
      ]);
    }
  });
}
