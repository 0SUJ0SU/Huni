import { describe, expect, it } from "vitest";
import { isViolation, violatedConstraint } from "./errors";

describe("violatedConstraint()", () => {
  it("finds the constraint on the error or down its causes", () => {
    expect(violatedConstraint({ constraint: "room_kos_id_name_active_unique" })).toBe("room_kos_id_name_active_unique");
    const wrapped = new Error("Failed query", { cause: new Error("driver", { cause: { constraint: "tenancy_max_occupants" } }) });
    expect(violatedConstraint(wrapped)).toBe("tenancy_max_occupants");
    expect(isViolation(wrapped, "tenancy_max_occupants")).toBe(true);
  });

  it("is null without one", () => {
    expect(violatedConstraint(new Error("plain"))).toBeNull();
    expect(violatedConstraint(undefined)).toBeNull();
    expect(violatedConstraint({ constraint: "" })).toBeNull();
  });
});
