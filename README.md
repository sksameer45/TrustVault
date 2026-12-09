# TrustVault

**TrustVault** is a zero-trust, server-enforced secure document sharing system with immediate access revocation, strict `view` vs. `download` permission enforcement, owner-only controls, and a tamper-evident append-only audit trail.

---

## Security Guarantees Implemented

- **G1 — No Unauthorized Access**: Every document is private by default. Every request authenticates the server-side `HttpOnly` session and evaluates `authorizeDocumentAction()` (`src/server/services/authz.ts`) against live database state. Files are stored outside the public web root under random UUID keys.
- **G2 — Immediate Revocation**: Revoking access sets `revoked_at` in `document_shares` and immediately blocks all access via document IDs, download endpoints, and share tokens. Re-sharing revokes previous tokens, and responses send `Cache-Control: no-store`.
- **G3 — Permission Levels Enforced Server-Side**: `view` recipients can preview inline (`/view`) while `/download` strictly requires `'download'` permission (refusing `view` users with `403 Forbidden`).
- **G4 — Owner-Only Controls**: Only the document's owner (or an `admin`) can share, revoke, delete, or read a document's audit log. Signup hardcodes `role = 'user'` to block mass assignment.
- **G5 — Complete, Tamper-Evident Audit Trail**: Every security-relevant action (`register`, `login`, `login_failed`, `logout`, `upload`, `share`, `revoke`, `view`, `download`, `delete`, `access_denied`) appends an HMAC-SHA256 hash-chained entry. Database triggers (`migrations/*/002_audit_immutability.sql`) block `UPDATE`/`DELETE`, and `GET /api/audit/verify` verifies full chain integrity.

---

## Tech Stack

- **Backend**: Node.js 22+, TypeScript, Express 5, Multer, Helmet
- **Database**: Built-in `node:sqlite` (local zero-config) or PostgreSQL via `pg` (`DATABASE_URL`)
- **Frontend**: React 19, Vite, TypeScript, Lucide Icons
- **Testing**: `node --test` + `supertest`

---

## Running Locally in VS Code

### 1. Prerequisites
- **Node.js v22+** (`node -v`) — required for built-in `node:sqlite`
- **npm** (`npm -v`)

### 2. Install & Configure
Open `c:\projects\trustvault` in VS Code and open the integrated terminal (`Ctrl + ~`):

```bash
npm install
cp .env.example .env
```

*(On Windows PowerShell, use `Copy-Item .env.example .env`. Leaving `DATABASE_URL=` blank automatically uses a local SQLite database at `./data/trustvault.db`.)*

### 3. Run Database Migrations
```bash
npm run migrate
```

### 4. Run in Development Mode (Hot Reload)
```bash
npm run dev:all
```
- Frontend Vite Dev Server: `http://localhost:5173` (open this in your browser)
- Backend API Server: `http://localhost:3000` (proxied automatically via Vite)

### 5. Build & Run Production Mode Locally
```bash
npm run build
npm start
```
Then open `http://localhost:3000`.

### 6. Run Security & Functional Tests
```bash
npm test
```

### 7. Optional: Create / Promote an Admin Account
```bash
npm run seed:admin -- admin@company.com "StrongPassword123!" "Security Admin"
```

---

## Deployment (Render / Railway / Fly.io / Docker)

1. Provision a PostgreSQL database (e.g., Render Postgres, Neon, or Railway Postgres) and set `DATABASE_URL`.
2. Set environment variables:
   - `NODE_ENV=production`
   - `DATABASE_URL=postgres://...`
   - `AUDIT_HMAC_SECRET=<64-char random secret>`
   - `STORAGE_DIR=/var/data/storage` (attach a persistent disk/volume if keeping uploaded files across restarts)
3. Build & start commands:
   - Build command: `npm install && npm run build`
   - Start command: `npm start` (automatically runs ordered migrations on startup).

---

## Project Structure

- `migrations/` — Dialect-specific SQL migrations (`sqlite/` and `pg/`) including audit immutability triggers
- `src/server/services/authz.ts` — Centralized server-side authorization checks (G1–G4)
- `src/server/services/audit.ts` — Atomic HMAC-SHA256 hash-chained audit writer and verifier (G5)
- `src/server/services/auth.ts` — `scrypt` password hashing & server-side session management
- `src/server/services/storage.ts` — Safe UUID file storage & XSS MIME neutralization
- `src/server/routes/` — `auth.ts`, `documents.ts`, `shares.ts`, `audit.ts`
- `src/client/` — React frontend
- `tests/security.test.ts` — Automated integration tests covering accounts, G1–G5, and security hardening
- `THREATS.md` — Threat model mapped to code controls and tests
- `PROMPTS.md` — AI engineering log and fixes
