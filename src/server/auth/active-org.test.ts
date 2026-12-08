import { describe, expect, it } from "vitest";
import { pickActiveOrg } from "./active-org";

describe("pickActiveOrg", () => {
  it.each([
    { case: "no membership", orgs: [], last: null, expected: null },
    { case: "no membership, stale last org", orgs: [], last: "org_gone", expected: null },
    { case: "one membership", orgs: ["org_a"], last: null, expected: "org_a" },
    { case: "one membership, last org elsewhere", orgs: ["org_a"], last: "org_gone", expected: "org_a" },
    { case: "several, last org still valid", orgs: ["org_a", "org_b"], last: "org_b", expected: "org_b" },
    { case: "several, last org removed", orgs: ["org_a", "org_b"], last: "org_gone", expected: null },
    { case: "several, no last org", orgs: ["org_a", "org_b"], last: null, expected: null },
    { case: "duplicate rows for one org", orgs: ["org_a", "org_a"], last: null, expected: "org_a" },
  ])("$case → $expected", ({ orgs, last, expected }) => {
    expect(pickActiveOrg(orgs, last)).toBe(expected);
  });
});
