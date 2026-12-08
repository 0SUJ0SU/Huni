/**
 * The active org at sign-in (spec section 7): one membership → that org;
 * several → `last_org_id` if it's still one of them, else none (the chooser
 * asks); none → none (the onboarding chooser).
 */
export function pickActiveOrg(memberOrgIds: readonly string[], lastOrgId: string | null | undefined): string | null {
  const orgIds = [...new Set(memberOrgIds)];
  if (orgIds.length === 1) return orgIds[0]!;
  if (lastOrgId && orgIds.includes(lastOrgId)) return lastOrgId;
  return null;
}
