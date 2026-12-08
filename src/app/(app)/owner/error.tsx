"use client";

import { ErrorView } from "../../_states/error-view";

/** Inbox and Account, or the tab pages' frame, failed to load. */
export default function RoleError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} />;
}
