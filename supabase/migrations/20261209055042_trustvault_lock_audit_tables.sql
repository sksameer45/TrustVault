/*
# Lock down audit tables at the privilege level

1. Changes
- Revoke ALL privileges (SELECT/INSERT/UPDATE/DELETE) on `audit_logs` and `audit_secret` from anon, authenticated, and PUBLIC.
- These tables were already protected by RLS with zero policies; this removes the table-level grants too, so no client role can even attempt an operation.

2. Security
- Completes G5: the audit log is reachable exclusively through SECURITY DEFINER functions (log_audit, read_audit_log, verify_audit_chain).
*/

REVOKE ALL ON public.audit_logs FROM anon, authenticated, PUBLIC;
REVOKE ALL ON public.audit_secret FROM anon, authenticated, PUBLIC;
