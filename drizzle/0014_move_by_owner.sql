ALTER TABLE "move_request" ADD COLUMN "by_owner" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Moves the owner already made: only those told the tenant with `stay.moved`.
UPDATE "move_request" r
   SET "by_owner" = true
  FROM "notification" n
 WHERE n."kind" = 'stay.moved'
   AND n."org_id" = r."org_id"
   AND n."member_id" = r."member_id"
   AND n."params"->>'toRoomId' = r."to_room_id"
   AND n."params"->>'moveOn' = r."move_on"::text;
