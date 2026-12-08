-- occupancy.member_id: NO ACTION, checked at commit (spec section 16, gap 3).
-- Deleting an organization cascades to its members and, through kos and room,
-- to its occupancies in the same transaction, so the deferred check passes.
-- Deleting only a member who still has occupancy history fails at commit.
ALTER TABLE "occupancy" ALTER CONSTRAINT "occupancy_member_fk" DEFERRABLE INITIALLY DEFERRED;
