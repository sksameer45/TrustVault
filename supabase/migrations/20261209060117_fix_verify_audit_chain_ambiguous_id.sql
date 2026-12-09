/*
# Fix remaining ambiguous column reference in verify_audit_chain

1. Problem
- The DECLARE-block initializer `SELECT secret FROM public.audit_secret WHERE id = 1` still collided with the RETURNS TABLE output column `id`, causing 42702 at function entry.

2. Fix
- Qualify the column as `audit_secret.id` in the initializer.

3. Security
- No grant or behavior change.
*/

CREATE OR REPLACE FUNCTION public.verify_audit_chain(p_limit int DEFAULT 500, p_offset bigint DEFAULT 0)
RETURNS TABLE (
  id bigint, entry_hash text, valid boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_secret text := (SELECT audit_secret.secret FROM public.audit_secret WHERE audit_secret.id = 1);
  r record;
  v_expected text;
  v_prev_id bigint;
  v_prev_hash text;
BEGIN
  v_prev_id := NULL;
  FOR r IN
    SELECT * FROM public.audit_logs
    WHERE audit_logs.id > p_offset ORDER BY audit_logs.id LIMIT LEAST(p_limit, 1000)
  LOOP
    v_expected := encode(hmac(convert_to(concat_ws('|',
        COALESCE(r.actor_id::text, '-'), r.action, COALESCE(r.document_id::text, '-'),
        COALESCE(r.target_user_id::text, '-'), COALESCE(r.detail, '-'),
        extract(epoch FROM r.created_at)::bigint::text, r.prev_hash), 'utf8'),
      convert_to(v_secret, 'utf8'), 'sha256'), 'hex');

    -- valid if the entry's own hash matches its content AND it links to the
    -- immediately preceding entry in the chain
    IF r.entry_hash = v_expected
       AND (v_prev_id IS NULL OR r.prev_hash = v_prev_hash) THEN
      RETURN QUERY SELECT r.id, r.entry_hash, true;
    ELSE
      RETURN QUERY SELECT r.id, r.entry_hash, false;
    END IF;
    v_prev_id := r.id;
    v_prev_hash := r.entry_hash;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.verify_audit_chain(int, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_audit_chain(int, bigint) TO authenticated;
