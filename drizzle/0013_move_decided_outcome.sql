-- Custom migration: `moveRequest.decided` now says approved, declined or
-- cancelled, where it said `approved` true or false. Only a request that had
-- been approved has a move date, so a "false" with one was a cancelled move.
UPDATE "notification" n
   SET "params" = (n."params" - 'approved') || jsonb_build_object(
         'outcome', CASE WHEN (n."params"->>'approved')::boolean THEN 'approved' WHEN r."move_on" IS NOT NULL THEN 'cancelled' ELSE 'declined' END,
         'moveOn', coalesce(n."params"->>'moveOn', r."move_on"::text))
  FROM "move_request" r
 WHERE n."kind" = 'moveRequest.decided'
   AND n."params" ? 'approved'
   AND r."id" = n."params"->>'requestId';
