# TrustVault — AI Usage & Prompt Engineering Log (`PROMPTS.md`)

This log documents how AI was used while building **TrustVault**, specifically highlighting mistakes, edge cases, and subtle bugs caught during review and testing, and the exact fixes applied.

---

## 1. Hash-Chained Audit Log vs. Database Immutability Triggers

- **What happened**: Initially, the design called for including the auto-incremented `seq` primary key inside the SHA-256 `entry_hash` payload (`SHA256(seq | prev_hash | ...)`). Because `seq` is assigned by SQLite/PostgreSQL during `INSERT`, computing the hash *after* `INSERT` would have required a follow-up `UPDATE audit_logs SET entry_hash = ...` statement.
- **Why that was wrong**: Migration `002_audit_immutability.sql` enforces `BEFORE UPDATE` and `BEFORE DELETE` triggers that abort any mutation on `audit_logs`. A post-insert `UPDATE` would either fail against the trigger or force us to weaken the trigger!
- **What I changed**: Removed `seq` from the pre-insert `computeEntryHash()` payload (using the deterministic UUID `id` + `prev_hash` + timestamp + actor + action + document + target + details + IP instead), computed the HMAC-SHA256 hash *before* `INSERT` inside a serialized `db.transaction`, and kept a strict monotonic `seq === expectedSeq` check inside `verifyAuditChain()` (`src/server/services/audit.ts`) so row deletion or sequence gaps are still caught.

---

## 2. Express 5 Typing & Wildcard Routing Pitfalls

- **What happened**: When implementing the production SPA fallback and extracted route handlers like `handleRevokeShare` in `src/server/routes/documents.ts`, Express 5 (`express@^5.1.0`) behaved differently from Express 4:
  1. Wildcard route strings like `app.get('*')` break under Express 5's updated `path-to-regexp`.
  2. Extracted `(req: Request, res: Response)` handlers type `req.params.id` as `string | string[]`, which failed `tsc -p tsconfig.server.json` with `TS2345` and `TS2322` during `npm run build`.
- **What I changed**: Replaced wildcard string matching with `app.use((req, res, next) => ...)` for the SPA fallback in `src/server/app.ts`, and explicitly normalized `String(req.params.id)` and `String(req.params.shareId)` inside `handleRevokeShare`. Verified cleanly with `npm run build`.

---

## 3. Preventing Duplicate `view` Audit Entries (G5 Accuracy)

- **What happened**: In the initial frontend + API flow, opening a document fetched both metadata (`GET /api/documents/:id`) and file content (`GET /api/documents/:id/view`). Additionally, React development mode (`<StrictMode>`) invokes `useEffect` twice on mount.
- **Why that was wrong**: Guarantee **G5** requires that *"Every action above writes exactly one entry"*. If both metadata and `/view` logged `'view'`, or if React mounted twice without a guard, opening one document once would pollute the audit log with 2–3 `'view'` entries.
- **What I changed**:
  - Kept `GET /api/documents/:id` and `GET /api/shares/token/:token` as authorization-checked metadata reads without emitting `'view'`, emitting `'view'` strictly in `/view` when document bytes are actually served.
  - Added a `loadedPreviewKey` ref guard in `src/client/src/pages/DocumentDetailPage.tsx` and avoided double-mount `<StrictMode>` side effects so opening a document emits **exactly one** `view` event (verified in `tests/security.test.ts`).

---

## 4. Re-Sharing & Permission Downgrade Leaving Old Share Tokens Valid

- **What happened**: Consider a case where Alice shares Document X with Bob at `'download'` permission (generating `share_token_1`), and later changes Bob's access to `'view'`-only by creating a new share row.
- **Why that was wrong**: If the previous `'download'` row in `document_shares` stayed `revoked_at IS NULL`, Bob could still use `share_token_1` via `/api/shares/token/:token/download` to bypass the downgrade!
- **What I changed**: Inside `POST /api/documents/:id/shares` (`src/server/routes/documents.ts`), wrapped the operation in `db.transaction()` to immediately set `revoked_at = now()` on any existing active shares for `(document_id, shared_with_user_id)` before inserting the new share and fresh `share_token`. Added an explicit assertion for this downgrade/re-share scenario in the `G2` test.

---

## 5. Stored XSS Risk on Inline Document Previews

- **What happened**: Supporting `Content-Disposition: inline` on `/api/documents/:id/view` for convenient browser previews creates a classic Stored XSS vector if a user uploads a `.svg` or `.html` file containing `<script>` tags and shares it with a colleague.
- **What I changed**: Added `safeInlineMimeType()` in `src/server/services/storage.ts` to rewrite `text/html`, `image/svg+xml`, `application/xhtml+xml`, `xml`, and JS MIME types to `text/plain; charset=utf-8` on `/view`, paired with `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; ... sandbox`. Added a dedicated automated test in `tests/security.test.ts` verifying `.svg` script neutralization and filename path-traversal sanitization (`../../evil.svg` -> `evil.svg`).

---

## 6. Cross-Database SQLite + PostgreSQL Driver Compatibility

- **What happened**: Needing both zero-config local execution in VS Code (SQLite) and real managed DB deployment (PostgreSQL) without maintaining two separate codebases.
- **What I changed**: Built a unified `DbClient` abstraction (`src/server/db/index.ts`) using Node 22's built-in `node:sqlite` locally (avoiding Windows native `node-gyp` build issues) and `pg` when `DATABASE_URL` is configured, translating `?` placeholders to `$1..$N` safely and keeping separate dialect-specific DDL/trigger migrations in `migrations/sqlite/` and `migrations/pg/`.
