import crypto from 'node:crypto';
import { loadConfig } from '../src/server/config.js';
import { createDb } from '../src/server/db/index.js';
import { runMigrations } from '../src/server/db/migrate.js';
import { hashPassword, normalizeEmail } from '../src/server/services/auth.js';
import { appendAuditLog } from '../src/server/services/audit.js';

/**
 * CLI script to create or promote a server-side admin account.
 * Usage: npm run seed:admin -- admin@trustvault.local "StrongPass123!" "Security Admin"
 */
async function main(): Promise<void> {
  const [rawEmail, password, name = 'Security Admin'] = process.argv.slice(2);
  if (!rawEmail || !password) {
    console.error('Usage: npm run seed:admin -- <email> <password> [name]');
    process.exit(1);
  }

  const email = normalizeEmail(rawEmail);
  const config = loadConfig();
  const db = createDb({ databaseUrl: config.databaseUrl, sqlitePath: config.sqlitePath });
  await runMigrations(db);

  const existing = await db.queryOne<{ id: string }>('SELECT id FROM users WHERE email = ?', [email]);
  if (existing) {
    await db.execute("UPDATE users SET role = 'admin' WHERE id = ?", [existing.id]);
    console.log(`Promoted existing user ${email} to admin.`);
  } else {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await db.execute(
      `INSERT INTO users (id, email, name, password_hash, role, created_at)
       VALUES (?, ?, ?, ?, 'admin', ?)`,
      [id, email, name, hashPassword(password), now]
    );
    await appendAuditLog(db, config.auditHmacSecret, {
      actorId: id,
      actorEmail: email,
      action: 'register',
      details: { role: 'admin', source: 'cli_seed' },
    });
    console.log(`Created admin user ${email}.`);
  }

  await db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
