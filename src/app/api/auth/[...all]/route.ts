import { toNextJsHandler } from "better-auth/next-js";
import { auth, ensureAuthReady } from "@/server/auth/better-auth";

const handler = toNextJsHandler(auth);

export async function GET(request: Request): Promise<Response> {
  await ensureAuthReady();
  return handler.GET(request);
}

export async function POST(request: Request): Promise<Response> {
  await ensureAuthReady();
  return handler.POST(request);
}
