# Project memory

## Product intent & audience

- **TrustVault** — secure document-sharing app built for a hiring challenge (7-day deadline, submissions locked at Fri 11 Dec 2026, 9:00 AM).
- Core flows: sign up/login, private-by-default uploads, owner grants per-user `view` or `view + download` shares, immediate revocation, append-only audit trail with tamper verification, "My Documents" / "Shared With Me" listings.
- Hard gates: G1 server-side authorization on every access; G2 revocation effective immediately (all paths, incl. direct links/tokens); G3 permission levels enforced server-side; G4 only owner/admin can share/revoke/delete; G5 complete, tamper-evident audit trail (actor, action, document, timestamp).
- Audience: challenge graders — deployment must be publicly reachable, explainable code required (live walkthroughs), README + THREATS.md + PROMPTS.md are graded deliverables.
- Owner attribution: "Developed by **Sameer**" footer on every page including auth.

## Brand personality & voice

- Serious, security-focused, trustworthy; professional SaaS tone.
- Emphasis on demonstrable security guarantees (audit verification surfaced as a user-facing feature: "Verify chain" button).

## Visual design & UX direction

- Original dark color palette — must be preserved (explicit user requirement; do not restyle).
- Layout: app shell with top navigation + routed pages (Dashboard, My Documents, Shared With Me, Audit Log) plus a separate auth page; original layout must be preserved.
- Components: document cards/table rows with owner vs. shared badges and permission badges; upload with 10 MB limit and file-type whitelist; share manager modal/inline UI granting "view only" or "view + download"; one-click revoke; disabled download button for view-only shares on Shared With Me.
- Dashboard: stat cards (doc count, shared-with-you count, storage used) + recent documents list.
- Audit page: table of entries + "Verify chain" action with success/failure feedback.
- Auth page: validation, error messages, footer with attribution.
- Responsive required.

## Decisions, constraints & rationale

- Stack: Vite + React (JSX, Tailwind, lucide-react icons), react-router-dom; `@/` path alias; backend on Supabase (chosen because the runtime platform provides it) instead of a separately deployed Node/PostgreSQL backend — supabase JS client + edge function for file serving.
- Authorization enforced via Supabase RLS policies and security-definer SQL functions (`share_document`, `revoke_share`, download checks) — never client-side hiding alone.
- Storage: private bucket with per-user folder policies; files served through an edge function that re-checks active share at request time (guarantees immediate revocation on all paths).
- Audit: `audit_logs` append-only via trusted functions only; each entry carries HMAC-SHA256 hash chained to the previous (pgcrypto, `extensions` schema); `audit_secret` table locked down; default grants explicitly revoked on audit tables.
- Login, failed login, logout, upload, share, revoke, view, download all write one audit entry each.
- No mock responses; real functionality only. Incremental changes with explanations; preserve existing UI.
- Fixed real bug: mutual-recursion infinite loop between `documents` and `document_shares` RLS policies — broken via a security-definer helper function.
- Test accounts seeded for verification: owner/viewer/downloader@test.local (pending cleanup before submission).
- Typecheck and production build pass; permission logic verified directly against the database.

## Open questions & assumptions

- Grading brief expects PostgreSQL + independently deployed backend + Netlify frontend; current Supabase approach (Postgres under the hood, edge function backend) — confirm this satisfies "independently deployed backend" or plan a Netlify + separate-backend variant.
- Outstanding before submission: write THREATS.md (threats + tests proving each), PROMPTS.md (honest AI-usage log), README with deploy instructions; clean up seeded test accounts; run end-to-end two-browser upload/share/revoke test on the live app.
- Admin role defined in gates (owner **or** admin) but admin user creation/management flow not yet addressed.
- Repo must stay private until deadline; ensure commit history is genuine and ongoing.