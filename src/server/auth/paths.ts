/**
 * The app's fixed paths, in one place.
 */
export const SIGN_IN_PATH = "/sign-in";
/** The email and password form. */
export const SIGN_IN_EMAIL_PATH = "/sign-in/email";
export const SIGN_UP_PATH = "/sign-up";
/** After sign-up and after asking for a reset link. */
export const CHECK_EMAIL_PATH = "/check-email";
/** Where the reset link lands, with ?token=. */
export const NEW_PASSWORD_PATH = "/new-password";
/** "No kos yet": the onboarding chooser for a user with no membership. */
export const START_PATH = "/start";
/** "Set up your kos": the owner's first kos. */
export const SET_UP_KOS_PATH = "/start/kos";
/** "I have a code from my kos", and where invite links and QR codes open with a code after it. */
export const JOIN_PATH = "/join";
export const joinPath = (code: string) => `${JOIN_PATH}/${encodeURIComponent(code)}`;
/** Public. Google's consent screen links to it too. */
export const PRIVACY_PATH = "/privacy";
/** Goes on to the Join page with the code kept in `huni_join`. */
export const JOIN_RESUME_PATH = "/join/resume";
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
