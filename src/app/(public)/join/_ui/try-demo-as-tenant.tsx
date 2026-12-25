"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Button } from "@/components/button";
import { type DemoState, tryDemo } from "../../../demo-actions";

/** Under a demo code's error: opens the demo as Rani, whose side of it the code was for. */
export function TryDemoAsTenant() {
  const t = useTranslations("join");
  const tErrors = useTranslations("auth.demo.errors");
  const [state, action, pending] = useActionState<DemoState, FormData>(tryDemo, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="role" value="tenant" />
      <Button type="submit" variant="white" edge block pending={pending}>
        {t("tryDemo")}
      </Button>
      {state.error && !pending && (
        <p role="alert" className="px-1 text-secondary font-medium text-danger-text">
          {tErrors(state.error)}
        </p>
      )}
    </form>
  );
}
