ALTER TABLE "occupancy" ALTER COLUMN "tenancy_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "room" ALTER COLUMN "room_type_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "room" ADD CONSTRAINT "room_status_manual" CHECK ("room"."status" <> 'occupied');