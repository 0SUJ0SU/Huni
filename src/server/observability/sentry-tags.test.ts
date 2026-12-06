import { describe, expect, it } from "vitest";
import { actorTags, hashOrgId } from "./sentry-tags";

describe("Sentry actor tags", () => {
  it("hashes the org id the same way every time, without exposing it", () => {
    const orgId = "HiNA12y0BsfSKORZtE41XBJJRlLEKfy9";
    const hash = hashOrgId(orgId);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(hashOrgId(orgId)).toBe(hash);
    expect(hash).not.toContain(orgId.slice(0, 8));
    expect(hashOrgId("another-org")).not.toBe(hash);
  });

  it("tags role, demo flag and org hash only", () => {
    expect(actorTags({ role: "caretaker", isDemo: true, orgId: "org_1" })).toEqual({
      role: "caretaker",
      is_demo: "true",
      org: hashOrgId("org_1"),
    });
  });
});
