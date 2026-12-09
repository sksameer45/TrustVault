import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'File exceeds maximum allowed size (15 MB)' });
      return;
    }
    res.status(400).json({ error: `Upload error: ${err.message}` });
    return;
  }

  console.error('[TrustVault Error]', err);
  res.status(500).json({ error: 'Internal server error' });
}
