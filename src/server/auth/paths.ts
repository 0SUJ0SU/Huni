/**
 * Where requireMember() sends people. The pages arrive in session 2; the paths
 * live here so they change in one place.
 */
export const SIGN_IN_PATH = "/sign-in";
/** "No kos yet": the onboarding chooser for a user with no membership. */
export const START_PATH = "/start";
/** The org chooser: memberships, but no active org that is still valid. */
export const CHOOSE_PLACE_PATH = "/choose-place";

/** Each role's home, opened after sign-in and after switching org. */
export const ROLE_HOME = {
  owner: "/owner",
  caretaker: "/caretaker",
  tenant: "/tenant",
} as const;

/** "Demo ended": the demo org expired or was cleaned up. */
export const DEMO_ENDED_PATH = "/demo-ended";
