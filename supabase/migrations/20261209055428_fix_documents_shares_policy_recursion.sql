/*
# Fix infinite recursion between documents and document_shares RLS policies

1. Problem
- The `documents` SELECT policy queried `document_shares`, and the `document_shares` SELECT policy queried `documents`. Postgres detected mutual recursion and raised "infinite recursion detected in policy".

2. Fix
- New SECURITY DEFINER, STABLE helper `is_shared_with(p_document_id uuid, p_user_id uuid)`: returns true when an ACTIVE (revoked_at IS NULL) share exists for that user and document. Runs as its owner, so it bypasses RLS and breaks the recursion.
- Rewrite the `documents` SELECT policy to use this helper instead of querying document_shares directly.
- The `document_shares` policy keeps querying documents directly (documents no longer references document_shares), so no cycle remains.

3. Security
- `is_shared_with` is read-only and takes both document and user explicitly from the policy context; EXECUTE revoked from PUBLIC/anon (policies call it as part of RLS evaluation).
*/

CREATE OR REPLACE FUNCTION public.is_shared_with(p_document_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.document_shares
    WHERE document_shares.document_id = p_document_id
      AND document_shares.user_id = p_user_id
      AND document_shares.revoked_at IS NULL
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_shared_with(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_shared_with(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS "documents_select_owner_or_shared" ON public.documents;
CREATE POLICY "documents_select_owner_or_shared" ON public.documents
FOR SELECT TO authenticated
USING (
  owner_id = auth.uid()
  OR public.is_shared_with(documents.id, auth.uid())
);
