import { type NextRequest, NextResponse } from "next/server";
import { REQUESTED_PATH_HEADER } from "./server/auth/next-path";

/**
 * Role pages only: passes the path and query that was asked for on to the
 * page as a request header, so requireMember() can keep it through sign-in
 * (spec section 10, Role routing). Any value a client sent is replaced.
 * No auth checks here: requireMember() does those on every page.
 */
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set(REQUESTED_PATH_HEADER, `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/owner/:path*", "/caretaker/:path*", "/tenant/:path*"],
};
