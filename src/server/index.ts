import { loadConfig } from './config.js';
import { createDb } from './db/index.js';
import { runMigrations } from './db/migrate.js';
import { createApp } from './app.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createDb({
    databaseUrl: config.databaseUrl,
    sqlitePath: config.sqlitePath,
  });

  const applied = await runMigrations(db);
  if (applied.length > 0) {
    console.log(`[TrustVault] Applied migrations (${db.dialect}): ${applied.join(', ')}`);
  }

  const { app } = createApp(db, config);

  const server = app.listen(config.port, () => {
    console.log(
      `[TrustVault] Server listening on http://localhost:${config.port} (db=${db.dialect}, env=${config.nodeEnv})`
    );
  });

  const shutdown = async () => {
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[TrustVault] Fatal startup error:', err);
  process.exit(1);
});
