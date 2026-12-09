/*
# Fix ambiguous column reference in verify_audit_chain

1. Problem
- Calling `verify_audit_chain` failed with "column reference \"id\" is ambiguous" (42702). Inside the function, the output parameter `id` (from RETURNS TABLE) collided with `audit_logs.id` in the WHERE clause and in the linked-entry subquery.

2. Fix
- Schema-qualify every `audit_logs.id` reference inside the function body so the output variable no longer shadows the column.

3. Security
- No change to grants or behavior; the function remains SECURITY DEFINER, authenticated-only.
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
  v_secret text := (SELECT secret FROM public.audit_secret WHERE id = 1);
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
