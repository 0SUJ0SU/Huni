-- storage_cleanup is admin-only, like join_attempt: RLS forced with no policy,
-- and no grants to app_user (default privileges gave it some on create).
ALTER TABLE "storage_cleanup" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON "storage_cleanup" FROM app_user;--> statement-breakpoint
REVOKE ALL ON "storage_cleanup" FROM PUBLIC;
