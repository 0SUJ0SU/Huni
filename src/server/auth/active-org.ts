/**
 * The active org at sign-in. One membership gives that org. With several, it's
 * `last_org_id` if that's still one of them, else none and the chooser asks.
 * With none, it's none (the onboarding chooser).
 */
export function pickActiveOrg(memberOrgIds: readonly string[], lastOrgId: string | null | undefined): string | null {
  const orgIds = [...new Set(memberOrgIds)];
  if (orgIds.length === 1) return orgIds[0]!;
  if (lastOrgId && orgIds.includes(lastOrgId)) return lastOrgId;
  return null;
}
