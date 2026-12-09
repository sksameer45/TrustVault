/*
# Fix storage read policy for shared users

1. Problem
- The `documents_read_owner_or_active_share` storage policy joined `documents` and `document_shares` inline. With the caller as a shared (non-owner) user, RLS evaluation of those tables inside the policy returned no match, so shared users could not read shared files through the edge function ("Could not read document contents").

2. Fix
- New SECURITY DEFINER, STABLE helper `can_read_storage_object(p_path text)`: returns true when the caller owns the object's top-level folder OR holds an active share on the document stored at that path (via `is_shared_with`). Runs as owner, bypassing nested RLS.
- Storage SELECT policy now uses this single helper.

3. Security
- Same guarantees as before: owner-folder rule plus active-share rule only. Helper EXECUTE granted to authenticated only (also used by RLS evaluation).
*/

CREATE OR REPLACE FUNCTION public.can_read_storage_object(p_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (storage.foldername(p_path))[1] = auth.uid()::text
  OR public.is_shared_with(
    (SELECT d.id FROM public.documents d WHERE d.storage_path = p_path),
    auth.uid()
  );
$$;

REVOKE EXECUTE ON FUNCTION public.can_read_storage_object(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_storage_object(text) TO authenticated;

DROP POLICY IF EXISTS "documents_read_owner_or_active_share" ON storage.objects;
CREATE POLICY "documents_read_owner_or_active_share" ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'documents' AND public.can_read_storage_object(name));
