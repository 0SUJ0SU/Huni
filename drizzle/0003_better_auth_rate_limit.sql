CREATE TABLE "rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_unique" UNIQUE("key")
);
--> statement-breakpoint
-- Better Auth's rate limit counters (spec section 7). Like the other Better Auth
-- tables: RLS off, read and written only through Better Auth, which runs as app_user.
GRANT SELECT, INSERT, UPDATE, DELETE ON "rate_limit" TO app_user;
