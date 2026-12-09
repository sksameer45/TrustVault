/*
# Access-decision and audit-logging functions for the file-serving edge function

1. New Functions
- `can_access_document(p_document_id)`: returns (can_view, can_download, is_owner, permission). The single server-side authorization decision used before any document bytes are served. Owner: view+download. Active download share: view+download. Active view share: view only. Revoked/no share: nothing.
- `log_audit(p_action, p_document_id, p_target, p_detail)`: authenticated users may append to the audit log ONLY through this function. The action is a fixed allowlist; the actor is always auth.uid(), never a caller-supplied value. Keeps the log complete (login, view, download, access-denied events) while audit_logs itself remains ungranted to clients.

2. Security
- `can_access_document` is the enforcement point (G1/G2/G3): only shares with revoked_at IS NULL count.
- `log_audit` allowlists actions so a client cannot forge arbitrary chain entries; EXECUTE granted to authenticated only.
- Ambiguous column references are schema-qualified throughout.
*/

CREATE OR REPLACE FUNCTION public.can_access_document(p_document_id uuid)
RETURNS TABLE (can_view boolean, can_download boolean, is_owner boolean, permission text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_perm text;
  v_is_owner boolean;
BEGIN
  SELECT (d.owner_id = auth.uid()) INTO v_is_owner FROM public.documents d WHERE d.id = p_document_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT false, false, false, ''::text;
    RETURN;
  END IF;

  IF v_is_owner OR public.my_role() = 'admin' THEN
    RETURN QUERY SELECT true, true, v_is_owner, 'owner'::text;
    RETURN;
  END IF;

  SELECT s.permission INTO v_perm
  FROM public.document_shares s
  WHERE s.document_id = p_document_id AND s.user_id = auth.uid() AND s.revoked_at IS NULL;

  IF FOUND AND v_perm = 'download' THEN
    RETURN QUERY SELECT true, true, false, v_perm;
  ELSIF FOUND THEN
    RETURN QUERY SELECT true, false, false, v_perm;
  ELSE
    RETURN QUERY SELECT false, false, false, ''::text;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.log_audit(
  p_action text, p_document_id uuid, p_target uuid, p_detail text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF p_action NOT IN (
    'auth.login', 'auth.logout', 'auth.login_failed',
    'document.viewed', 'document.downloaded', 'document.deleted',
    'access.denied', 'share.token.denied'
  ) THEN
    RAISE EXCEPTION 'Audit action not allowed';
  END IF;
  PERFORM public.audit_append(auth.uid(), p_action, p_document_id, p_target, p_detail);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.can_access_document(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_document(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.log_audit(text, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_audit(text, uuid, uuid, text) TO authenticated;
