CREATE TYPE "public"."condition_check_kind" AS ENUM('move_in', 'move_out');--> statement-breakpoint
CREATE TYPE "public"."invite_kind" AS ENUM('tenant', 'caretaker');--> statement-breakpoint
CREATE TYPE "public"."move_out_reason" AS ENUM('finished_studies', 'new_job', 'another_kos', 'too_expensive', 'other');--> statement-breakpoint
CREATE TYPE "public"."move_out_status" AS ENUM('sent', 'confirmed', 'withdrawn', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."move_request_status" AS ENUM('waiting', 'pending', 'approved', 'declined', 'withdrawn', 'done');--> statement-breakpoint
CREATE TYPE "public"."tenancy_rent_reason" AS ENUM('start', 'price_change', 'type_change', 'room_rent_change');--> statement-breakpoint
CREATE TABLE "join_attempt" (
	"id" text PRIMARY KEY NOT NULL,
	"key_hash" text NOT NULL,
	"ok" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "join_attempt" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "condition_check" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"room_id" text NOT NULL,
	"tenancy_id" text NOT NULL,
	"occupancy_id" text NOT NULL,
	"kind" "condition_check_kind" NOT NULL,
	"keys_count" smallint,
	"keys_total" smallint,
	"done_by" text NOT NULL,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "condition_check_id_org_id_unique" UNIQUE("id","org_id"),
	CONSTRAINT "condition_check_occupancy_id_kind_unique" UNIQUE("occupancy_id","kind"),
	CONSTRAINT "condition_check_keys" CHECK (("condition_check"."keys_count" is null or "condition_check"."keys_count" between 0 and 20) and ("condition_check"."keys_total" is null or "condition_check"."keys_total" between 0 and 20))
);
--> statement-breakpoint
ALTER TABLE "condition_check" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "condition_item" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"check_id" text NOT NULL,
	"area" text NOT NULL,
	"custom" boolean DEFAULT false NOT NULL,
	"note" text,
	"flagged" boolean DEFAULT false NOT NULL,
	"photo_path" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "condition_item_area" CHECK (case when "condition_item"."custom" then char_length(btrim("condition_item"."area")) between 1 and 40 else "condition_item"."area" in ('bed', 'wardrobe', 'bathroom', 'ac_lights') end),
	CONSTRAINT "condition_item_note_length" CHECK ("condition_item"."note" is null or char_length("condition_item"."note") <= 200)
);
--> statement-breakpoint
ALTER TABLE "condition_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invite_code" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"kind" "invite_kind" NOT NULL,
	"code" text NOT NULL,
	"kos_id" text NOT NULL,
	"room_id" text,
	"move_in_on" date,
	"created_by" text NOT NULL,
	"expires_at" timestamp with time zone DEFAULT now() + interval '7 days' NOT NULL,
	"used_at" timestamp with time zone,
	"used_by_member_id" text,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invite_code_code_unique" UNIQUE("code"),
	CONSTRAINT "invite_code_kind_fields" CHECK (("invite_code"."kind" = 'tenant') = ("invite_code"."room_id" is not null) and ("invite_code"."kind" = 'tenant') = ("invite_code"."move_in_on" is not null)),
	CONSTRAINT "invite_code_format" CHECK ("invite_code"."code" ~ '^[A-Z]{3}-[2-9A-HJKMNP-Z]{6}$')
);
--> statement-breakpoint
ALTER TABLE "invite_code" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "member_profile" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"member_id" text NOT NULL,
	"display_name" text NOT NULL,
	"phone" text,
	"emergency_name" text,
	"emergency_relation" text,
	"emergency_phone" text,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_profile_member_id_unique" UNIQUE("member_id"),
	CONSTRAINT "member_profile_phone" CHECK ("member_profile"."phone" is null or "member_profile"."phone" ~ '^\+62[0-9]{9,12}$'),
	CONSTRAINT "member_profile_emergency_phone" CHECK ("member_profile"."emergency_phone" is null or "member_profile"."emergency_phone" ~ '^\+62[0-9]{9,12}$'),
	CONSTRAINT "member_profile_emergency_name_length" CHECK ("member_profile"."emergency_name" is null or char_length("member_profile"."emergency_name") <= 60),
	CONSTRAINT "member_profile_emergency_relation_length" CHECK ("member_profile"."emergency_relation" is null or char_length("member_profile"."emergency_relation") <= 30)
);
--> statement-breakpoint
ALTER TABLE "member_profile" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "move_out_notice" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"member_id" text NOT NULL,
	"occupancy_id" text NOT NULL,
	"last_day" date NOT NULL,
	"reason" "move_out_reason",
	"status" "move_out_status" DEFAULT 'sent' NOT NULL,
	"confirmed_by" text,
	"confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "move_out_notice" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "move_request" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"kos_id" text NOT NULL,
	"member_id" text NOT NULL,
	"with_member_id" text,
	"from_room_id" text NOT NULL,
	"to_room_id" text NOT NULL,
	"status" "move_request_status" NOT NULL,
	"position" integer NOT NULL,
	"move_on" date,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "move_request_rooms_differ" CHECK ("move_request"."from_room_id" <> "move_request"."to_room_id"),
	CONSTRAINT "move_request_members_differ" CHECK ("move_request"."with_member_id" is null or "move_request"."with_member_id" <> "move_request"."member_id"),
	CONSTRAINT "move_request_approved_date" CHECK ("move_request"."status" <> 'approved' or "move_request"."move_on" is not null)
);
--> statement-breakpoint
ALTER TABLE "move_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notification" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"member_id" text NOT NULL,
	"kos_id" text NOT NULL,
	"kind" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "room_type" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"kos_id" text NOT NULL,
	"name" text NOT NULL,
	"size_label" text,
	"max_occupants" smallint DEFAULT 1 NOT NULL,
	"facilities" text[] DEFAULT '{}'::text[] NOT NULL,
	"custom_facilities" text[] DEFAULT '{}'::text[] NOT NULL,
	"price" bigint NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_type_id_org_id_unique" UNIQUE("id","org_id"),
	CONSTRAINT "room_type_id_kos_id_org_id_unique" UNIQUE("id","kos_id","org_id"),
	CONSTRAINT "room_type_name_length" CHECK (char_length(btrim("room_type"."name")) between 1 and 40),
	CONSTRAINT "room_type_size_label_length" CHECK ("room_type"."size_label" is null or char_length("room_type"."size_label") <= 20),
	CONSTRAINT "room_type_max_occupants" CHECK ("room_type"."max_occupants" between 1 and 2),
	CONSTRAINT "room_type_price" CHECK ("room_type"."price" > 0 and "room_type"."price" <= 100000000),
	CONSTRAINT "room_type_facilities_known" CHECK ("room_type"."facilities" <@ array['ac', 'own_bathroom', 'water_heater', 'wardrobe', 'desk', 'window', 'bed', 'fan']::text[]),
	CONSTRAINT "room_type_custom_facilities_count" CHECK (cardinality("room_type"."custom_facilities") <= 10)
);
--> statement-breakpoint
ALTER TABLE "room_type" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tenancy" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"room_id" text NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenancy_id_org_id_unique" UNIQUE("id","org_id"),
	CONSTRAINT "tenancy_id_room_id_org_id_unique" UNIQUE("id","room_id","org_id"),
	CONSTRAINT "tenancy_dates" CHECK ("tenancy"."ends_on" is null or "tenancy"."ends_on" >= "tenancy"."starts_on")
);
--> statement-breakpoint
ALTER TABLE "tenancy" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tenancy_rent" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"tenancy_id" text NOT NULL,
	"amount" bigint NOT NULL,
	"from_date" date NOT NULL,
	"reason" "tenancy_rent_reason" NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenancy_rent_tenancy_id_from_date_unique" UNIQUE("tenancy_id","from_date"),
	CONSTRAINT "tenancy_rent_amount" CHECK ("tenancy_rent"."amount" > 0 and "tenancy_rent"."amount" <= 100000000)
);
--> statement-breakpoint
ALTER TABLE "tenancy_rent" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP INDEX "occupancy_member_id_current_unique";--> statement-breakpoint
ALTER TABLE "kos" ADD COLUMN "notice_period_days" smallint DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "occupancy" ADD COLUMN "tenancy_id" text;--> statement-breakpoint
ALTER TABLE "room" ADD COLUMN "room_type_id" text;--> statement-breakpoint
ALTER TABLE "room" ADD COLUMN "rent_override" bigint;--> statement-breakpoint
ALTER TABLE "occupancy" ADD CONSTRAINT "occupancy_id_tenancy_id_org_id_unique" UNIQUE("id","tenancy_id","org_id");--> statement-breakpoint
ALTER TABLE "occupancy" ADD CONSTRAINT "occupancy_id_member_id_org_id_unique" UNIQUE("id","member_id","org_id");--> statement-breakpoint
ALTER TABLE "room" ADD CONSTRAINT "room_id_kos_id_org_id_unique" UNIQUE("id","kos_id","org_id");--> statement-breakpoint
ALTER TABLE "condition_check" ADD CONSTRAINT "condition_check_tenancy_fk" FOREIGN KEY ("tenancy_id","room_id","org_id") REFERENCES "public"."tenancy"("id","room_id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "condition_check" ADD CONSTRAINT "condition_check_occupancy_fk" FOREIGN KEY ("occupancy_id","tenancy_id","org_id") REFERENCES "public"."occupancy"("id","tenancy_id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "condition_check" ADD CONSTRAINT "condition_check_done_by_fk" FOREIGN KEY ("done_by","org_id") REFERENCES "public"."member"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "condition_item" ADD CONSTRAINT "condition_item_check_fk" FOREIGN KEY ("check_id","org_id") REFERENCES "public"."condition_check"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_code" ADD CONSTRAINT "invite_code_kos_fk" FOREIGN KEY ("kos_id","org_id") REFERENCES "public"."kos"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_code" ADD CONSTRAINT "invite_code_room_fk" FOREIGN KEY ("room_id","kos_id","org_id") REFERENCES "public"."room"("id","kos_id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_code" ADD CONSTRAINT "invite_code_created_by_fk" FOREIGN KEY ("created_by","org_id") REFERENCES "public"."member"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invite_code" ADD CONSTRAINT "invite_code_used_by_fk" FOREIGN KEY ("used_by_member_id","org_id") REFERENCES "public"."member"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_profile" ADD CONSTRAINT "member_profile_member_fk" FOREIGN KEY ("member_id","org_id") REFERENCES "public"."member"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "move_out_notice" ADD CONSTRAINT "move_out_notice_occupancy_fk" FOREIGN KEY ("occupancy_id","member_id","org_id") REFERENCES "public"."occupancy"("id","member_id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "move_out_notice" ADD CONSTRAINT "move_out_notice_confirmed_by_fk" FOREIGN KEY ("confirmed_by","org_id") REFERENCES "public"."member"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "move_request" ADD CONSTRAINT "move_request_from_room_fk" FOREIGN KEY ("from_room_id","kos_id","org_id") REFERENCES "public"."room"("id","kos_id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "move_request" ADD CONSTRAINT "move_request_to_room_fk" FOREIGN KEY ("to_room_id","kos_id","org_id") REFERENCES "public"."room"("id","kos_id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "move_request" ADD CONSTRAINT "move_request_member_fk" FOREIGN KEY ("member_id","org_id") REFERENCES "public"."member"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "move_request" ADD CONSTRAINT "move_request_with_member_fk" FOREIGN KEY ("with_member_id","org_id") REFERENCES "public"."member"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "move_request" ADD CONSTRAINT "move_request_decided_by_fk" FOREIGN KEY ("decided_by","org_id") REFERENCES "public"."member"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_member_fk" FOREIGN KEY ("member_id","org_id") REFERENCES "public"."member"("id","organization_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_kos_fk" FOREIGN KEY ("kos_id","org_id") REFERENCES "public"."kos"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_type" ADD CONSTRAINT "room_type_kos_fk" FOREIGN KEY ("kos_id","org_id") REFERENCES "public"."kos"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy" ADD CONSTRAINT "tenancy_room_fk" FOREIGN KEY ("room_id","org_id") REFERENCES "public"."room"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_rent" ADD CONSTRAINT "tenancy_rent_tenancy_fk" FOREIGN KEY ("tenancy_id","org_id") REFERENCES "public"."tenancy"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenancy_rent" ADD CONSTRAINT "tenancy_rent_created_by_fk" FOREIGN KEY ("created_by","org_id") REFERENCES "public"."member"("id","organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "join_attempt_key_hash_created_at_idx" ON "join_attempt" USING btree ("key_hash","created_at");--> statement-breakpoint
CREATE INDEX "condition_check_org_id_room_id_idx" ON "condition_check" USING btree ("org_id","room_id");--> statement-breakpoint
CREATE INDEX "condition_item_org_id_check_id_idx" ON "condition_item" USING btree ("org_id","check_id");--> statement-breakpoint
CREATE INDEX "invite_code_org_id_kos_id_idx" ON "invite_code" USING btree ("org_id","kos_id");--> statement-breakpoint
CREATE INDEX "invite_code_org_id_room_id_idx" ON "invite_code" USING btree ("org_id","room_id");--> statement-breakpoint
CREATE INDEX "member_profile_org_id_member_id_idx" ON "member_profile" USING btree ("org_id","member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "move_out_notice_occupancy_id_open_unique" ON "move_out_notice" USING btree ("occupancy_id") WHERE "move_out_notice"."status" in ('sent', 'confirmed');--> statement-breakpoint
CREATE INDEX "move_out_notice_org_id_member_id_idx" ON "move_out_notice" USING btree ("org_id","member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "move_request_member_id_open_unique" ON "move_request" USING btree ("member_id") WHERE "move_request"."status" in ('waiting', 'pending', 'approved');--> statement-breakpoint
CREATE INDEX "move_request_org_id_to_room_id_idx" ON "move_request" USING btree ("org_id","to_room_id");--> statement-breakpoint
CREATE INDEX "move_request_org_id_member_id_idx" ON "move_request" USING btree ("org_id","member_id");--> statement-breakpoint
CREATE INDEX "notification_org_id_member_id_created_at_idx" ON "notification" USING btree ("org_id","member_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "room_type_kos_id_name_active_unique" ON "room_type" USING btree ("kos_id","name") WHERE "room_type"."archived_at" is null;--> statement-breakpoint
CREATE INDEX "room_type_org_id_kos_id_idx" ON "room_type" USING btree ("org_id","kos_id");--> statement-breakpoint
CREATE INDEX "tenancy_org_id_room_id_idx" ON "tenancy" USING btree ("org_id","room_id");--> statement-breakpoint
CREATE INDEX "tenancy_rent_org_id_tenancy_id_idx" ON "tenancy_rent" USING btree ("org_id","tenancy_id");--> statement-breakpoint
ALTER TABLE "occupancy" ADD CONSTRAINT "occupancy_tenancy_fk" FOREIGN KEY ("tenancy_id","room_id","org_id") REFERENCES "public"."tenancy"("id","room_id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room" ADD CONSTRAINT "room_room_type_fk" FOREIGN KEY ("room_type_id","kos_id","org_id") REFERENCES "public"."room_type"("id","kos_id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "occupancy_org_id_member_id_idx" ON "occupancy" USING btree ("org_id","member_id");--> statement-breakpoint
CREATE INDEX "occupancy_org_id_tenancy_id_idx" ON "occupancy" USING btree ("org_id","tenancy_id");--> statement-breakpoint
ALTER TABLE "kos" ADD CONSTRAINT "kos_notice_period_days" CHECK ("kos"."notice_period_days" between 0 and 90);--> statement-breakpoint
ALTER TABLE "room" ADD CONSTRAINT "room_rent_override" CHECK ("room"."rent_override" is null or ("room"."rent_override" > 0 and "room"."rent_override" <= 100000000));--> statement-breakpoint
CREATE POLICY "org_isolation" ON "condition_check" AS PERMISSIVE FOR ALL TO "app_user" USING (org_id = nullif(current_setting('app.org_id', true), '')) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), ''));--> statement-breakpoint
CREATE POLICY "org_isolation" ON "condition_item" AS PERMISSIVE FOR ALL TO "app_user" USING (org_id = nullif(current_setting('app.org_id', true), '')) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), ''));--> statement-breakpoint
CREATE POLICY "org_isolation" ON "invite_code" AS PERMISSIVE FOR ALL TO "app_user" USING (org_id = nullif(current_setting('app.org_id', true), '')) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), ''));--> statement-breakpoint
CREATE POLICY "org_isolation" ON "member_profile" AS PERMISSIVE FOR ALL TO "app_user" USING (org_id = nullif(current_setting('app.org_id', true), '')) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), ''));--> statement-breakpoint
CREATE POLICY "org_isolation" ON "move_out_notice" AS PERMISSIVE FOR ALL TO "app_user" USING (org_id = nullif(current_setting('app.org_id', true), '')) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), ''));--> statement-breakpoint
CREATE POLICY "org_isolation" ON "move_request" AS PERMISSIVE FOR ALL TO "app_user" USING (org_id = nullif(current_setting('app.org_id', true), '')) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), ''));--> statement-breakpoint
CREATE POLICY "org_isolation" ON "notification" AS PERMISSIVE FOR ALL TO "app_user" USING (org_id = nullif(current_setting('app.org_id', true), '')) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), ''));--> statement-breakpoint
CREATE POLICY "org_isolation" ON "room_type" AS PERMISSIVE FOR ALL TO "app_user" USING (org_id = nullif(current_setting('app.org_id', true), '')) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), ''));--> statement-breakpoint
CREATE POLICY "org_isolation" ON "tenancy" AS PERMISSIVE FOR ALL TO "app_user" USING (org_id = nullif(current_setting('app.org_id', true), '')) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), ''));--> statement-breakpoint
CREATE POLICY "org_isolation" ON "tenancy_rent" AS PERMISSIVE FOR ALL TO "app_user" USING (org_id = nullif(current_setting('app.org_id', true), '')) WITH CHECK (org_id = nullif(current_setting('app.org_id', true), ''));