"use server";

import { redirect } from "next/navigation";
import { callAuth } from "@/server/auth/call-auth";
import { SIGN_IN_PATH } from "@/server/auth/paths";

/** Signs out through Better Auth's endpoint. The browser's demo cookie stays, so sign-in can still offer "Continue your demo". */
export async function signOut(): Promise<never> {
  await callAuth("/sign-out", {});
  redirect(SIGN_IN_PATH);
}
