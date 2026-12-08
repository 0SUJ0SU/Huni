"use client";

import { ErrorView } from "./_states/error-view";

/** Anything outside the role pages' own boundaries failed, such as a role's layout loading the actor. */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} page />;
}
