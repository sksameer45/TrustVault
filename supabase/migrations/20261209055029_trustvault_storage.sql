/*
# Private document storage bucket

1. New Objects
- Storage bucket `documents` (private, 10 MB limit, no public access). Document bytes live here, never in the frontend.
- Path convention: `<owner-uuid>/<random-uuid>` so one account cannot write into another's namespace.

2. Security
- INSERT: authenticated users may upload only into their own top-level folder.
- SELECT (signed-URL creation): the owner, or a caller with an ACTIVE (revoked_at IS NULL) share on the document row whose storage_path matches the object. Revoking the share row instantly removes storage read rights too (G2).
- DELETE: owner only (must match the object's owning folder).
- Bucket is private: no anonymous reads, no public URLs, only short-lived signed URLs created after the server-side permission check.
*/

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'documents', 'documents', false, 10485760,
  ARRAY[
    'application/pdf',
    'image/png', 'image/jpeg', 'image/gif', 'image/webp',
    'text/plain', 'text/csv', 'text/markdown',
    'application/json',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip'
  ]
)
ON CONFLICT (id) DO UPDATE
SET file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types,
    public = false;

DROP POLICY IF EXISTS "documents_upload_own_folder" ON storage.objects;
CREATE POLICY "documents_upload_own_folder" ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'documents'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "documents_read_owner_or_active_share" ON storage.objects;
CREATE POLICY "documents_read_owner_or_active_share" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'documents'
  AND (
    (storage.foldername(name))[1] = auth.uid()::text
    OR EXISTS (
      SELECT 1 FROM public.documents d
      JOIN public.document_shares s ON s.document_id = d.id
      WHERE d.storage_path = name
        AND s.user_id = auth.uid()
        AND s.revoked_at IS NULL
    )
  )
);

DROP POLICY IF EXISTS "documents_delete_own_folder" ON storage.objects;
CREATE POLICY "documents_delete_own_folder" ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'documents'
  AND (storage.foldername(name))[1] = auth.uid()::text
);
