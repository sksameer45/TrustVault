import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import request from 'supertest';
import { loadConfig } from '../src/server/config.js';
import { createDb, type DbClient } from '../src/server/db/index.js';
import { runMigrations } from '../src/server/db/migrate.js';
import { createApp } from '../src/server/app.js';
import { verifyAuditChain } from '../src/server/services/audit.js';
import { hashPassword } from '../src/server/services/auth.js';

interface TestEnv {
  tempDir: string;
  db: DbClient;
  app: ReturnType<typeof createApp>['app'];
  auditSecret: string;
}

async function setupTestEnv(): Promise<TestEnv> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trustvault-test-'));
  const sqlitePath = path.join(tempDir, 'test.db');
  const storageDir = path.join(tempDir, 'storage');
  const auditSecret = 'test-audit-hmac-secret-32-bytes-minimum';

  const config = loadConfig({
    nodeEnv: 'test',
    databaseUrl: '',
    sqlitePath,
    storageDir,
    auditHmacSecret: auditSecret,
  });

  const db = createDb({ sqlitePath });
  await runMigrations(db);
  const { app } = createApp(db, config);

  return { tempDir, db, app, auditSecret };
}

async function registerAgent(
  app: TestEnv['app'],
  name: string,
  email: string,
  password = 'Password123!'
) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/register').send({ name, email, password });
  assert.equal(res.status, 201);
  return { agent, user: res.body.user as { id: string; email: string; name: string; role: string } };
}

describe('TrustVault Security & Functional Guarantees (G1-G5)', () => {
  let env: TestEnv;

  beforeEach(async () => {
    env = await setupTestEnv();
  });

  afterEach(async () => {
    await env.db.close();
    fs.rmSync(env.tempDir, { recursive: true, force: true });
  });

  it('Accounts: prevents role self-assignment, sets HttpOnly cookie, and invalidates session on logout', async () => {
    const agent = request.agent(env.app);
    // Attempt privilege escalation by sending role: 'admin' in signup payload
    const regRes = await agent.post('/api/auth/register').send({
      name: 'Mallory',
      email: 'mallory@test.local',
      password: 'StrongPassword123!',
      role: 'admin',
    });

    assert.equal(regRes.status, 201);
    assert.equal(regRes.body.user.role, 'user');

    const setCookieHeader = regRes.headers['set-cookie']?.[0] ?? '';
    assert.match(setCookieHeader, /HttpOnly/i);

    const meRes = await agent.get('/api/auth/me');
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.email, 'mallory@test.local');

    // Logout revokes server-side session
    const logoutRes = await agent.post('/api/auth/logout');
    assert.equal(logoutRes.status, 200);

    // Replaying the exact old cookie after logout is rejected
    const rawCookie = setCookieHeader.split(';')[0];
    const replayRes = await request(env.app).get('/api/auth/me').set('Cookie', rawCookie);
    assert.equal(replayRes.status, 401);
  });

  it('G1: Documents are private by default and unreachable by unshared users or guessed IDs', async () => {
    const alice = await registerAgent(env.app, 'Alice', 'alice@test.local');
    const bob = await registerAgent(env.app, 'Bob', 'bob@test.local');

    const uploadRes = await alice.agent
      .post('/api/documents')
      .field('title', 'Board Strategy')
      .attach('file', Buffer.from('Top secret quarterly plan'), 'strategy.txt');

    assert.equal(uploadRes.status, 201);
    const docId = uploadRes.body.document.id as string;

    // Unauthenticated access rejected
    assert.equal((await request(env.app).get(`/api/documents/${docId}`)).status, 401);
    assert.equal((await request(env.app).get(`/api/documents/${docId}/view`)).status, 401);
    assert.equal((await request(env.app).get(`/api/documents/${docId}/download`)).status, 401);

    // Bob (ordinary user without share) cannot list or access Alice's document
    const bobList = await bob.agent.get('/api/documents');
    assert.equal(bobList.status, 200);
    assert.equal(bobList.body.owned.length, 0);
    assert.equal(bobList.body.sharedWithMe.length, 0);

    const bobMeta = await bob.agent.get(`/api/documents/${docId}`);
    assert.equal(bobMeta.status, 403);
    assert.equal(bobMeta.body.document, undefined);

    assert.equal((await bob.agent.get(`/api/documents/${docId}/view`)).status, 403);
    assert.equal((await bob.agent.get(`/api/documents/${docId}/download`)).status, 403);

    // Guessed non-existent UUID returns 404
    const fakeId = crypto.randomUUID();
    assert.equal((await bob.agent.get(`/api/documents/${fakeId}/view`)).status, 404);
  });

  it('G3: Enforces view vs download permissions server-side across document IDs and share tokens', async () => {
    const alice = await registerAgent(env.app, 'Alice', 'alice@test.local');
    const viewer = await registerAgent(env.app, 'Viewer', 'viewer@test.local');
    const downloader = await registerAgent(env.app, 'Downloader', 'downloader@test.local');
    const outsider = await registerAgent(env.app, 'Outsider', 'outsider@test.local');

    const uploadRes = await alice.agent
      .post('/api/documents')
      .field('title', 'Payroll Ledger')
      .attach('file', Buffer.from('emp1,100000'), 'payroll.csv');
    const docId = uploadRes.body.document.id as string;

    const shareView = await alice.agent
      .post(`/api/documents/${docId}/shares`)
      .send({ email: 'viewer@test.local', permission: 'view' });
    assert.equal(shareView.status, 201);
    const viewToken = shareView.body.share.shareToken as string;

    const shareDownload = await alice.agent
      .post(`/api/documents/${docId}/shares`)
      .send({ email: 'downloader@test.local', permission: 'download' });
    assert.equal(shareDownload.status, 201);
    const downloadToken = shareDownload.body.share.shareToken as string;

    // View-only user CAN view via ID and token, with no-store cache headers
    const v1 = await viewer.agent.get(`/api/documents/${docId}/view`);
    assert.equal(v1.status, 200);
    assert.match(v1.headers['cache-control'] ?? '', /no-store/);
    assert.match(v1.headers['content-disposition'] ?? '', /^inline;/);

    const v2 = await viewer.agent.get(`/api/shares/token/${viewToken}/view`);
    assert.equal(v2.status, 200);

    // View-only user CANNOT download via ID or share token (G3)
    const d1 = await viewer.agent.get(`/api/documents/${docId}/download`);
    assert.equal(d1.status, 403);
    const d2 = await viewer.agent.get(`/api/shares/token/${viewToken}/download`);
    assert.equal(d2.status, 403);

    // Download user CAN both view and download
    const dl1 = await downloader.agent.get(`/api/documents/${docId}/download`);
    assert.equal(dl1.status, 200);
    assert.match(dl1.headers['content-disposition'] ?? '', /^attachment;/);
    const dl2 = await downloader.agent.get(`/api/shares/token/${downloadToken}/download`);
    assert.equal(dl2.status, 200);

    // Outsider cannot hijack someone else's valid share token
    assert.equal((await outsider.agent.get(`/api/shares/token/${downloadToken}/view`)).status, 403);
    assert.equal((await outsider.agent.get(`/api/shares/token/${downloadToken}/download`)).status, 403);
  });

  it('G2: Revocation blocks access immediately across document IDs, download endpoints, and old share tokens', async () => {
    const alice = await registerAgent(env.app, 'Alice', 'alice@test.local');
    const bob = await registerAgent(env.app, 'Bob', 'bob@test.local');

    const uploadRes = await alice.agent
      .post('/api/documents')
      .field('title', 'Merger Agreement')
      .attach('file', Buffer.from('Confidential M&A terms'), 'merger.txt');
    const docId = uploadRes.body.document.id as string;

    const shareRes = await alice.agent
      .post(`/api/documents/${docId}/shares`)
      .send({ email: 'bob@test.local', permission: 'download' });
    const shareId = shareRes.body.share.id as string;
    const shareToken = shareRes.body.share.shareToken as string;

    // Works before revocation
    assert.equal((await bob.agent.get(`/api/documents/${docId}/view`)).status, 200);
    assert.equal((await bob.agent.get(`/api/documents/${docId}/download`)).status, 200);
    assert.equal((await bob.agent.get(`/api/shares/token/${shareToken}/download`)).status, 200);

    // Owner revokes Bob's share
    const revokeRes = await alice.agent.post(`/api/documents/${docId}/shares/${shareId}/revoke`);
    assert.equal(revokeRes.status, 200);

    // Every previously working endpoint is refused immediately
    assert.equal((await bob.agent.get(`/api/documents/${docId}`)).status, 403);
    assert.equal((await bob.agent.get(`/api/documents/${docId}/view`)).status, 403);
    assert.equal((await bob.agent.get(`/api/documents/${docId}/download`)).status, 403);
    assert.equal((await bob.agent.get(`/api/shares/token/${shareToken}`)).status, 403);
    assert.equal((await bob.agent.get(`/api/shares/token/${shareToken}/view`)).status, 403);
    assert.equal((await bob.agent.get(`/api/shares/token/${shareToken}/download`)).status, 403);

    // Also verify re-sharing at 'view' invalidates the old 'download' token
    const newShare = await alice.agent
      .post(`/api/documents/${docId}/shares`)
      .send({ email: 'bob@test.local', permission: 'view' });
    assert.equal(newShare.status, 201);
    assert.equal((await bob.agent.get(`/api/shares/token/${shareToken}/download`)).status, 403);
    assert.equal((await bob.agent.get(`/api/documents/${docId}/download`)).status, 403);
  });

  it('G4: Only owner (or admin) can share, revoke, delete, or read document audit logs', async () => {
    const alice = await registerAgent(env.app, 'Alice', 'alice@test.local');
    const bob = await registerAgent(env.app, 'Bob', 'bob@test.local');
    const charlie = await registerAgent(env.app, 'Charlie', 'charlie@test.local');

    const uploadRes = await alice.agent
      .post('/api/documents')
      .field('title', 'Design Specs')
      .attach('file', Buffer.from('Architecture v1'), 'specs.txt');
    const docId = uploadRes.body.document.id as string;

    const shareRes = await alice.agent
      .post(`/api/documents/${docId}/shares`)
      .send({ email: 'bob@test.local', permission: 'download' });
    const shareId = shareRes.body.share.id as string;

    // Bob has download permission, yet CANNOT share, list shares, revoke, read audit, or delete
    assert.equal(
      (await bob.agent.post(`/api/documents/${docId}/shares`).send({ email: 'charlie@test.local', permission: 'view' })).status,
      403
    );
    assert.equal((await bob.agent.get(`/api/documents/${docId}/shares`)).status, 403);
    assert.equal((await bob.agent.post(`/api/documents/${docId}/shares/${shareId}/revoke`)).status, 403);
    assert.equal((await bob.agent.delete(`/api/documents/${docId}/shares/${shareId}`)).status, 403);
    assert.equal((await bob.agent.get(`/api/documents/${docId}/audit`)).status, 403);
    assert.equal((await bob.agent.delete(`/api/documents/${docId}`)).status, 403);

    // Seed an admin account directly in DB and verify admin capabilities per G4
    const adminId = crypto.randomUUID();
    await env.db.execute(
      `INSERT INTO users (id, email, name, password_hash, role, created_at)
       VALUES (?, ?, ?, ?, 'admin', ?)`,
      [adminId, 'admin@test.local', 'Admin', hashPassword('AdminPass123!'), new Date().toISOString()]
    );
    const adminAgent = request.agent(env.app);
    const loginRes = await adminAgent
      .post('/api/auth/login')
      .send({ email: 'admin@test.local', password: 'AdminPass123!' });
    assert.equal(loginRes.status, 200);

    assert.equal((await adminAgent.get(`/api/documents/${docId}/audit`)).status, 200);
    assert.equal((await adminAgent.post(`/api/documents/${docId}/shares/${shareId}/revoke`)).status, 200);
  });

  it('G5: Audit trail writes exactly one entry per action, blocks API/DB mutations, and detects tampering', async () => {
    const alice = await registerAgent(env.app, 'Alice', 'alice@test.local');
    const bob = await registerAgent(env.app, 'Bob', 'bob@test.local');

    const uploadRes = await alice.agent
      .post('/api/documents')
      .field('title', 'Audit Target')
      .attach('file', Buffer.from('audit me'), 'audit.txt');
    const docId = uploadRes.body.document.id as string;

    const shareRes = await alice.agent
      .post(`/api/documents/${docId}/shares`)
      .send({ email: 'bob@test.local', permission: 'download' });
    const shareId = shareRes.body.share.id as string;

    await bob.agent.get(`/api/documents/${docId}/view`);
    await bob.agent.get(`/api/documents/${docId}/download`);
    await alice.agent.post(`/api/documents/${docId}/shares/${shareId}/revoke`);

    // Check owner's document audit log has exact 1:1 action counts
    const docAudit = await alice.agent.get(`/api/documents/${docId}/audit`);
    assert.equal(docAudit.status, 200);
    const actions = (docAudit.body.entries as Array<{ action: string }>).map((e) => e.action);
    assert.deepEqual(actions, ['revoke', 'download', 'view', 'share', 'upload']);

    // Bob cannot read Alice's document audit events via /api/audit
    const bobAudit = await bob.agent.get('/api/audit');
    assert.equal(bobAudit.status, 200);
    const bobDocEvents = (bobAudit.body.entries as Array<{ documentId: string | null }>).filter(
      (e) => e.documentId === docId
    );
    assert.equal(bobDocEvents.length, 0);

    // App refuses all mutation HTTP methods on /api/audit
    assert.equal((await alice.agent.post('/api/audit').send({ action: 'fake' })).status, 405);
    assert.equal((await alice.agent.put('/api/audit').send({ action: 'fake' })).status, 405);
    assert.equal((await alice.agent.patch('/api/audit').send({ action: 'fake' })).status, 405);
    assert.equal((await alice.agent.delete('/api/audit')).status, 405);
    assert.equal((await alice.agent.delete('/api/audit/1')).status, 405);

    // Chain verification passes
    const verifyRes = await alice.agent.get('/api/audit/verify');
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.valid, true);

    // SQLite database triggers refuse direct UPDATE and DELETE on audit_logs
    await assert.rejects(
      () => env.db.execute("UPDATE audit_logs SET action = 'tampered' WHERE seq = 1"),
      /append-only/i
    );
    await assert.rejects(
      () => env.db.execute('DELETE FROM audit_logs WHERE seq = 1'),
      /append-only/i
    );

    // Even if an attacker drops the DB trigger and edits a row directly, hash chain verification catches it
    await env.db.execScript('DROP TRIGGER prevent_audit_update;');
    await env.db.execute("UPDATE audit_logs SET actor_email = 'forged@evil.com' WHERE seq = 2");
    const tamperedVerify = await verifyAuditChain(env.db, env.auditSecret);
    assert.equal(tamperedVerify.valid, false);
    assert.equal(tamperedVerify.brokenAtSeq, 2);
  });

  it('Security hardening: neutralizes uploaded SVG/HTML XSS and sanitizes traversal filenames', async () => {
    const alice = await registerAgent(env.app, 'Alice', 'alice@test.local');

    const svgPayload = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    const uploadRes = await alice.agent
      .post('/api/documents')
      .field('title', 'Evil SVG')
      .attach('file', Buffer.from(svgPayload), '../../evil.svg');

    assert.equal(uploadRes.status, 201);
    assert.equal(uploadRes.body.document.originalFilename, 'evil.svg');

    const docId = uploadRes.body.document.id as string;
    const viewRes = await alice.agent.get(`/api/documents/${docId}/view`);
    assert.equal(viewRes.status, 200);
    assert.match(viewRes.headers['content-type'] ?? '', /^text\/plain/i);
    assert.equal(viewRes.headers['x-content-type-options'], 'nosniff');
    assert.match(viewRes.headers['content-security-policy'] ?? '', /sandbox/);
  });
});
