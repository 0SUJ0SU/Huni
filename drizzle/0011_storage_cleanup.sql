CREATE TABLE "storage_cleanup" (
	"prefix" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "storage_cleanup" ENABLE ROW LEVEL SECURITY;