/**
 * The constraint a database error names, or null. Drizzle wraps the driver's
 * error, so both the error and its cause are checked. Trigger errors name
 * theirs too (`tenancy_max_occupants`, migration 0006).
 */
export function violatedConstraint(error: unknown): string | null {
  for (let e: unknown = error, depth = 0; e && depth < 4; e = (e as { cause?: unknown }).cause, depth++) {
    const constraint = (e as { constraint?: unknown }).constraint;
    if (typeof constraint === "string" && constraint !== "") return constraint;
  }
  return null;
}

/** Whether `error` came from the named constraint. */
export function isViolation(error: unknown, constraint: string): boolean {
  return violatedConstraint(error) === constraint;
}
