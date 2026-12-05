-- Custom migration: what drizzle-kit can't express (spec sections 5 and 6).

-- FORCE row-level security, so even a table owner is subject to the policies.
ALTER TABLE "kos" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "room" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "caretaker_assignment" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "occupancy" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "demo_launch" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "cron_run" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- app_user: read and write Huni tables (RLS applies) and Better Auth tables (RLS off,
-- only reachable through Better Auth). Nothing on admin-only tables.
GRANT SELECT, INSERT, UPDATE, DELETE ON "kos", "room", "caretaker_assignment", "occupancy" TO app_user;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "user", "session", "account", "verification", "organization", "member", "invitation" TO app_user;--> statement-breakpoint
REVOKE ALL ON "demo_launch", "cron_run" FROM app_user;--> statement-breakpoint
REVOKE ALL ON "demo_launch", "cron_run" FROM PUBLIC;--> statement-breakpoint

-- Tables made by later migrations (run as the owner) get the same grants. A new
-- org-owned table still needs its policy and FORCE (the RLS meta-test fails
-- without them); a new admin-only table must REVOKE ALL FROM app_user.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_user;--> statement-breakpoint

-- member: only Huni's roles, at most one owner per org, one membership per user per org.
ALTER TABLE "member" ADD CONSTRAINT "member_role_check" CHECK ("role" IN ('owner', 'caretaker', 'tenant'));--> statement-breakpoint
CREATE UNIQUE INDEX "member_one_owner_per_org" ON "member" ("organization_id") WHERE "role" = 'owner';--> statement-breakpoint
CREATE UNIQUE INDEX "member_organization_id_user_id_unique" ON "member" ("organization_id", "user_id");
