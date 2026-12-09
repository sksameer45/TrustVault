/*
# Audit hash chain and security operations functions

1. New Functions (all SECURITY DEFINER, fixed search_path = public, extensions)
- `audit_append(...)`: computes HMAC-SHA256 chain hash (via extensions.pgcrypto hmac) and inserts one audit row. Direct EXECUTE revoked from everyone; only internal/definer calls.
- `audit_append_service(...)`: same, for use inside triggers (the auth trigger has no JWT session).
- `share_document(p_document_id, p_user_id, p_permission)`: the share operation. Verifies caller is the document owner (or admin) before inserting; prevents self-share; updates an existing (possibly revoked) share instead of duplicating; writes the audit entry. Returns the share row.
- `revoke_share(p_share_id)`: the revoke operation. Verifies the caller owns the underlying document; sets revoked_at = now(). Every access path re-checks revoked_at IS NULL at read time, so access dies immediately (G2). Writes the audit entry.
- `assert_can_download(p_document_id)`: called before serving bytes. Raises unless caller is owner, admin, or holds an ACTIVE download share (G3).
- `my_role()`: returns the caller's profile role.
- `read_audit_log(p_limit, p_offset)`: owner/admin-readable audit trail. Users see entries where they are the actor, the document owner, or the share target; admins see everything.
- `verify_audit_chain(p_limit, p_offset)`: recomputes the HMAC-SHA256 chain and returns per-entry validity. Tamper-evidence proof (G5).

2. Security
- Every function derives the actor from auth.uid(), never from a parameter.
- EXECUTE revoked from PUBLIC/anon everywhere; granted only to authenticated where the app calls it.
- audit_logs stays unreachable by clients; these functions are the only door.
*/

CREATE OR REPLACE FUNCTION public.audit_append(
  p_actor uuid, p_action text, p_document uuid, p_target uuid, p_detail text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_prev text;
  v_row text;
BEGIN
  SELECT entry_hash INTO v_prev FROM public.audit_logs ORDER BY id DESC LIMIT 1;
  v_prev := COALESCE(v_prev, 'GENESIS');
  v_row := concat_ws('|',
    COALESCE(p_actor::text, '-'), p_action, COALESCE(p_document::text, '-'),
    COALESCE(p_target::text, '-'), COALESCE(p_detail, '-'),
    extract(epoch FROM now())::bigint::text, v_prev);
  INSERT INTO public.audit_logs (actor_id, action, document_id, target_user_id, detail, created_at, prev_hash, entry_hash)
  VALUES (p_actor, p_action, p_document, p_target, p_detail, now(), v_prev,
    encode(hmac(convert_to(v_row, 'utf8'), convert_to((SELECT secret FROM public.audit_secret WHERE id = 1), 'utf8'), 'sha256'), 'hex'));
END;
$$;

CREATE OR REPLACE FUNCTION public.audit_append_service(
  p_actor uuid, p_action text, p_document uuid, p_target uuid, p_detail text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  PERFORM public.audit_append(p_actor, p_action, p_document, p_target, p_detail);
END;
$$;

CREATE OR REPLACE FUNCTION public.my_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.share_document(
  p_document_id uuid, p_user_id uuid, p_permission text
) RETURNS public.document_shares
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_doc public.documents;
  v_existing public.document_shares;
  v_share public.document_shares;
BEGIN
  IF p_permission NOT IN ('view', 'download') THEN
    RAISE EXCEPTION 'Invalid permission level';
  END IF;

  SELECT * INTO v_doc FROM public.documents WHERE id = p_document_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Document not found';
  END IF;

  -- G4: only the owner (or an admin) may share
  IF v_doc.owner_id <> auth.uid() AND public.my_role() <> 'admin' THEN
    RAISE EXCEPTION 'Only the document owner can share this document';
  END IF;

  IF p_user_id = v_doc.owner_id THEN
    RAISE EXCEPTION 'Cannot share a document with its owner';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'User not found';
  END IF;

  SELECT * INTO v_existing FROM public.document_shares
  WHERE document_id = p_document_id AND user_id = p_user_id;

  IF FOUND THEN
    IF v_existing.revoked_at IS NULL AND v_existing.permission = p_permission THEN
      RETURN v_existing;
    END IF;
    UPDATE public.document_shares
    SET permission = p_permission, revoked_at = NULL, granted_by = auth.uid()
    WHERE id = v_existing.id
    RETURNING * INTO v_share;
    PERFORM public.audit_append(auth.uid(), 'share.updated', p_document_id, p_user_id,
      'permission set to ' || p_permission);
    RETURN v_share;
  END IF;

  INSERT INTO public.document_shares (document_id, user_id, permission, granted_by)
  VALUES (p_document_id, p_user_id, p_permission, auth.uid())
  RETURNING * INTO v_share;

  PERFORM public.audit_append(auth.uid(), 'share.created', p_document_id, p_user_id,
    'granted ' || p_permission || ' permission');
  RETURN v_share;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_share(p_share_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_share public.document_shares;
BEGIN
  SELECT * INTO v_share FROM public.document_shares WHERE id = p_share_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Share not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.documents
    WHERE id = v_share.document_id AND (owner_id = auth.uid() OR public.my_role() = 'admin')
  ) THEN
    RAISE EXCEPTION 'Only the document owner can revoke this share';
  END IF;

  IF v_share.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'Share is already revoked';
  END IF;

  UPDATE public.document_shares SET revoked_at = now() WHERE id = p_share_id;
  PERFORM public.audit_append(auth.uid(), 'share.revoked', v_share.document_id, v_share.user_id,
    'access revoked');
END;
$$;

CREATE OR REPLACE FUNCTION public.assert_can_download(p_document_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.documents WHERE id = p_document_id AND owner_id = auth.uid()) THEN
    RETURN;
  END IF;
  IF public.my_role() = 'admin' THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.document_shares
    WHERE document_id = p_document_id AND user_id = auth.uid()
      AND revoked_at IS NULL AND permission = 'download'
  ) THEN
    RAISE EXCEPTION 'Download not permitted for this document';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.read_audit_log(p_limit int DEFAULT 200, p_offset int DEFAULT 0)
RETURNS TABLE (
  id bigint, actor_id uuid, action text, document_id uuid, target_user_id uuid,
  detail text, created_at timestamptz, prev_hash text, entry_hash text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT a.id, a.actor_id, a.action, a.document_id, a.target_user_id, a.detail, a.created_at, a.prev_hash, a.entry_hash
  FROM public.audit_logs a
  WHERE public.my_role() = 'admin'
     OR a.actor_id = auth.uid()
     OR a.document_id IN (SELECT id FROM public.documents WHERE owner_id = auth.uid())
     OR a.target_user_id = auth.uid()
  ORDER BY a.id DESC
  LIMIT GREATEST(1, LEAST(p_limit, 500)) OFFSET GREATEST(0, p_offset)
$$;

CREATE OR REPLACE FUNCTION public.verify_audit_chain(p_limit int DEFAULT 500, p_offset bigint DEFAULT 0)
RETURNS TABLE (
  id bigint, entry_hash text, valid boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_secret text := (SELECT secret FROM public.audit_secret WHERE id = 1);
  r record;
  v_expected text;
  v_prev_id bigint;
BEGIN
  v_prev_id := NULL;
  FOR r IN
    SELECT * FROM public.audit_logs
    WHERE id > p_offset ORDER BY id LIMIT LEAST(p_limit, 1000)
  LOOP
    v_expected := encode(hmac(convert_to(concat_ws('|',
        COALESCE(r.actor_id::text, '-'), r.action, COALESCE(r.document_id::text, '-'),
        COALESCE(r.target_user_id::text, '-'), COALESCE(r.detail, '-'),
        extract(epoch FROM r.created_at)::bigint::text, r.prev_hash), 'utf8'),
      convert_to(v_secret, 'utf8'), 'sha256'), 'hex');

    -- valid if the hash matches AND it links to the immediately preceding entry
    IF r.entry_hash = v_expected
       AND (v_prev_id IS NULL OR r.prev_hash = (SELECT entry_hash FROM public.audit_logs WHERE id = v_prev_id)) THEN
      RETURN QUERY SELECT r.id, r.entry_hash, true;
    ELSE
      RETURN QUERY SELECT r.id, r.entry_hash, false;
    END IF;
    v_prev_id := r.id;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.audit_append(uuid, text, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.audit_append_service(uuid, text, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.my_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_role() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.share_document(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.share_document(uuid, uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.revoke_share(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_share(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.assert_can_download(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_can_download(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.read_audit_log(int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.read_audit_log(int, int) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.verify_audit_chain(int, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_audit_chain(int, bigint) TO authenticated;
