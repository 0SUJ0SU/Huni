import * as Sentry from "@sentry/nextjs";
import { lookupMember } from "@/server/auth/session";
import { checkPhotoPathFor, readCheckPhoto, uploadCheckPhoto } from "@/server/checks/photos";
import { NotAllowed, NotFound, Refused } from "@/server/errors";
import { MAX_PHOTO_BYTES } from "@/server/storage";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ itemId: string }> };

/** Maps a writer's outcome to a status. Anything unexpected is reported with `area=storage`. */
function failure(error: unknown): Response {
  if (error instanceof Refused) return Response.json({ code: error.code, params: error.params }, { status: 400 });
  if (error instanceof NotAllowed) return Response.json({ code: "not-allowed" }, { status: 403 });
  if (error instanceof NotFound) return Response.json({ code: "not-found" }, { status: 404 });
  Sentry.captureException(error, { tags: { area: "storage" } });
  return Response.json({ code: "failed" }, { status: 500 });
}

async function actorFrom(request: Request) {
  const lookup = await lookupMember(request.headers);
  return lookup.status === "member" ? lookup.actor : null;
}

/** One area's photo, as multipart form data in the `photo` field. Photos upload one at a time as they're taken. */
export async function POST(request: Request, { params }: Params): Promise<Response> {
  const actor = await actorFrom(request);
  if (!actor) return Response.json({ code: "signed-out" }, { status: 401 });
  const { itemId } = await params;
  try {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > MAX_PHOTO_BYTES + 64 * 1024) throw new Refused("photo-too-large", { maxBytes: MAX_PHOTO_BYTES });
    const form = await request.formData();
    const file = form.get("photo");
    if (!(file instanceof File)) throw new Refused("not-an-image");
    if (file.size > MAX_PHOTO_BYTES) throw new Refused("photo-too-large", { maxBytes: MAX_PHOTO_BYTES });
    await uploadCheckPhoto(actor, itemId, new Uint8Array(await file.arrayBuffer()));
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

/**
 * The photo itself, for people `check.read` allows. Each upload has its own
 * path, so the path is the ETag and a browser revalidates instead of reusing
 * a replaced photo.
 */
export async function GET(request: Request, { params }: Params): Promise<Response> {
  const actor = await actorFrom(request);
  if (!actor) return new Response(null, { status: 401 });
  const { itemId } = await params;
  try {
    const path = await checkPhotoPathFor(actor, itemId);
    const etag = `"${path.slice(path.lastIndexOf("/") + 1)}"`;
    const headers = { "Cache-Control": "private, no-cache", ETag: etag, "X-Content-Type-Options": "nosniff" };
    if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
    const photo = await readCheckPhoto(path);
    return new Response(photo.body, { headers: { ...headers, "Content-Type": photo.contentType } });
  } catch (error) {
    if (error instanceof NotAllowed || error instanceof NotFound) return new Response(null, { status: error instanceof NotAllowed ? 403 : 404 });
    return failure(error);
  }
}
