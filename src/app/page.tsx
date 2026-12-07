import { redirect } from "next/navigation";
import { landingForRequest } from "@/server/auth/landing";

/** "/" sends everyone where they belong: sign-in when signed out, else their home (spec section 10, Role routing). */
export default async function RootPage() {
  redirect(await landingForRequest());
}
