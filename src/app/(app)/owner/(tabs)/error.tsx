"use client";

import { ErrorView } from "../../../_states/error-view";

/** A tab page failed to load; the tab bar stays. */
export default function TabError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} />;
}
