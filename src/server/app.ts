import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { AppConfig } from './config.js';
import type { DbClient } from './db/index.js';
import { FileStorage } from './services/storage.js';
import { createAuthRouter } from './routes/auth.js';
import { createDocumentsRouter } from './routes/documents.js';
import { createSharesRouter } from './routes/shares.js';
import { createAuditRouter } from './routes/audit.js';
import { errorHandler } from './middleware/errorHandler.js';

export interface AppContext {
  app: express.Express;
  db: DbClient;
  storage: FileStorage;
  config: AppConfig;
}

export function createApp(db: DbClient, config: AppConfig): AppContext {
  const app = express();
  const storage = new FileStorage(config.storageDir);

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          frameSrc: ["'self'", 'blob:'],
          objectSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', async (_req, res) => {
    try {
      await db.queryOne('SELECT 1 AS ok');
      res.json({ ok: true, dialect: db.dialect, timestamp: new Date().toISOString() });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use('/api/auth', createAuthRouter(db, config));
  app.use('/api/documents', createDocumentsRouter(db, config, storage));
  app.use('/api/shares', createSharesRouter(db, config, storage));
  app.use('/api/audit', createAuditRouter(db, config));

  // Unknown API endpoints return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Serve built React frontend in production (or whenever dist/public exists)
  const publicDir = path.resolve(process.cwd(), 'dist', 'public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET') return next();
      res.sendFile(path.join(publicDir, 'index.html'));
    });
  }

  app.use(errorHandler);

  return { app, db, storage, config };
}
