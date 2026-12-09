import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

export interface AppConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  databaseUrl: string;
  sqlitePath: string;
  storageDir: string;
  sessionTtlHours: number;
  auditHmacSecret: string;
  corsOrigin: string;
  maxUploadBytes: number;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const databaseUrl = overrides.databaseUrl ?? process.env.DATABASE_URL ?? '';
  const sqlitePath =
    overrides.sqlitePath ??
    process.env.SQLITE_PATH ??
    path.resolve(process.cwd(), 'data', 'trustvault.db');
  const storageDir =
    overrides.storageDir ??
    process.env.STORAGE_DIR ??
    path.resolve(process.cwd(), 'storage');

  return {
    port: overrides.port ?? Number(process.env.PORT ?? 3000),
    nodeEnv,
    isProduction: nodeEnv === 'production',
    databaseUrl,
    sqlitePath,
    storageDir,
    sessionTtlHours: overrides.sessionTtlHours ?? Number(process.env.SESSION_TTL_HOURS ?? 24),
    auditHmacSecret:
      overrides.auditHmacSecret ??
      process.env.AUDIT_HMAC_SECRET ??
      'trustvault-dev-audit-hmac-secret-change-in-prod',
    corsOrigin: overrides.corsOrigin ?? process.env.CORS_ORIGIN ?? '',
    maxUploadBytes: overrides.maxUploadBytes ?? 15 * 1024 * 1024, // 15 MB
  };
}
