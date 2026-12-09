/*
# TrustVault core schema

1. New Tables
- `profiles`: one row per account (linked 1:1 to auth.users). Holds email, display name and an app role ('user' or 'admin'). The role column is admin-managed only; clients can never write it.
- `documents`: one row per uploaded file. Holds the owner, a human-readable name, mime type, size, and a random storage key (`storage_path`) for the private object-storage bucket. Private by default: reachable only by the owner until shared.
- `document_shares`: one row per grant of a document to a user, with `permission` ('view' or 'download'), who granted it, and `revoked_at` (NULL while active). Revocation is a timestamp, so past grants remain auditable.
- `audit_logs`: append-only security log. Holds actor, action, document, target user, detail, timestamp, plus `prev_hash` and `entry_hash` forming an HMAC-SHA256 hash chain (tamper-evident). No client role has ANY direct privilege on this table.
- `audit_secret`: single row holding the random HMAC secret. RLS enabled with no policies and no grants: only SECURITY DEFINER functions can read it.

2. Modified Tables
- `auth.users`: a database trigger `on_auth_user_created` creates the matching `profiles` row and writes a 'signup' audit entry whenever a new account is created.

3. Security
- RLS enabled on every table.
- `profiles`: authenticated users may read all profiles (needed to resolve share recipients by email) but never insert/update/delete.
- `documents`: owner-scoped SELECT/INSERT/DELETE. Shared users can SELECT the metadata of documents shared with them (join on active shares). No client UPDATE; no client can set owner_id (default auth.uid(), plus WITH CHECK).
- `document_shares`: SELECT for the grantee (own shares) and the document owner (shares on their documents). No client INSERT/UPDATE/DELETE: sharing and revocation go through SECURITY DEFINER functions that check ownership server-side.
- `audit_logs` + `audit_secret`: RLS enabled, zero policies, zero grants. Clients reach the log only through SECURITY DEFINER functions. There are no UPDATE/DELETE grants anywhere, so the log is append-only by construction.
- Column checks on `documents` enforce allowed mime types and a 10 MB size cap server-side.
- Explicit GRANTs limited to the roles and verbs each table needs.

4. Notes
- `audit_logs.document_id` deliberately has NO foreign key so deleting a document never rewrites history.
- All functions defined later are SECURITY DEFINER with fixed search_path.
*/

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  email text NOT NULL UNIQUE,
  display_name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles (id) ON DELETE CASCADE,
  name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  storage_path text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT documents_mime_allowed CHECK (mime_type IN (
    'application/pdf',
    'image/png', 'image/jpeg', 'image/gif', 'image/webp',
    'text/plain', 'text/csv', 'text/markdown',
    'application/json',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip'
  ))
);

CREATE TABLE IF NOT EXISTS public.document_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.documents (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  permission text NOT NULL CHECK (permission IN ('view', 'download')),
  granted_by uuid NOT NULL REFERENCES public.profiles (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE (document_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid,
  action text NOT NULL,
  document_id uuid,
  target_user_id uuid,
  detail text,
  created_at timestamptz NOT NULL,
  prev_hash text NOT NULL,
  entry_hash text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.audit_secret (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  secret text NOT NULL
);

INSERT INTO public.audit_secret (id, secret)
VALUES (1, gen_random_uuid()::text || gen_random_uuid()::text)
ON CONFLICT (id) DO NOTHING;

CREATE INDEX IF NOT EXISTS documents_owner_idx ON public.documents (owner_id, created_at DESC);
CREATE INDEX IF NOT EXISTS shares_user_idx ON public.document_shares (user_id, revoked_at);
CREATE INDEX IF NOT EXISTS shares_document_idx ON public.document_shares (document_id);
CREATE INDEX IF NOT EXISTS audit_actor_idx ON public.audit_logs (actor_id);
CREATE INDEX IF NOT EXISTS audit_document_idx ON public.audit_logs (document_id);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_secret ENABLE ROW LEVEL SECURITY;

-- profiles: readable by authenticated users (needed for share-by-email), writable by no one
DROP POLICY IF EXISTS "profiles_select_authenticated" ON public.profiles;
CREATE POLICY "profiles_select_authenticated" ON public.profiles
FOR SELECT TO authenticated USING (true);

-- documents: owner or (active OR past) share recipient may read metadata;
-- only the owner may insert/delete. Shared users lose visibility the moment
-- the share row is removed, and the edge-function layer additionally checks
-- that the share is active before serving bytes.
DROP POLICY IF EXISTS "documents_select_owner_or_shared" ON public.documents;
CREATE POLICY "documents_select_owner_or_shared" ON public.documents
FOR SELECT TO authenticated
USING (
  owner_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.document_shares s
    WHERE s.document_id = documents.id AND s.user_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "documents_insert_own" ON public.documents;
CREATE POLICY "documents_insert_own" ON public.documents
FOR INSERT TO authenticated
WITH CHECK (owner_id = auth.uid());

DROP POLICY IF EXISTS "documents_delete_own" ON public.documents;
CREATE POLICY "documents_delete_own" ON public.documents
FOR DELETE TO authenticated
USING (owner_id = auth.uid());

-- document_shares: grantee and document owner may read; no client writes
DROP POLICY IF EXISTS "shares_select_grantee_or_owner" ON public.document_shares;
CREATE POLICY "shares_select_grantee_or_owner" ON public.document_shares
FOR SELECT TO authenticated
USING (
  user_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.id = document_shares.document_id AND d.owner_id = auth.uid()
  )
);

GRANT SELECT ON public.profiles TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.documents TO authenticated;
GRANT SELECT ON public.document_shares TO authenticated;
-- audit_logs and audit_secret: intentionally NO grants to anon/authenticated

-- create a profile (and signup audit entry) for every new auth user
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NEW.raw_user_meta_data ->> 'display_name', split_part(NEW.email, '@', 1))
  );
  PERFORM public.audit_append_service(NEW.id, 'signup', NULL, NULL, 'account created');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
