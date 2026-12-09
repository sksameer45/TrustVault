import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig } from '../config.js';
import { createDb, type DbClient } from './index.js';

export async function runMigrations(db: DbClient): Promise<string[]> {
  await db.execScript(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const migrationsDir = path.resolve(process.cwd(), 'migrations', db.dialect);
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedRows = await db.query<{ id: string }>('SELECT id FROM schema_migrations');
  const applied = new Set(appliedRows.map((r) => r.id));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await db.transaction(async (tx) => {
      await tx.execScript(sql);
      await tx.execute('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)', [
        file,
        new Date().toISOString(),
      ]);
    });
    newlyApplied.push(file);
  }

  return newlyApplied;
}

const isCli =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  const config = loadConfig();
  const db = createDb({ databaseUrl: config.databaseUrl, sqlitePath: config.sqlitePath });
  runMigrations(db)
    .then((applied) => {
      console.log(
        applied.length > 0
          ? `Applied migrations (${db.dialect}): ${applied.join(', ')}`
          : `Database up to date (${db.dialect}).`
      );
      return db.close();
    })
    .catch((err) => {
      console.error('Migration failed:', err);
      process.exit(1);
    });
}
