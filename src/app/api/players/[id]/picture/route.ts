/**
 * Serves a player's profile picture to signed-in users. Someone without a picture gets a
 * stand-in with their initials, so every avatar on the site can simply point here.
 * A `?v=` (the picture's version) makes the answer cacheable for good; without it the
 * browser checks again after a few minutes, so a new picture shows up in lists too.
 */
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db/client";
import { players } from "@/db/schema";
import { initialsAvatarSvg } from "@/lib/names";
import { getCurrentUser } from "@/server/current-user";
import { getPicture } from "@/server/pictures";

const UNVERSIONED_CACHE_SECONDS = 300;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });
  const versioned = new URL(request.url).searchParams.has("v");
  const cache = versioned ? "private, max-age=31536000, immutable" : `private, max-age=${UNVERSIONED_CACHE_SECONDS}`;

  const db = getDb();
  const picture = await getPicture(db, id);
  if (picture) {
    return new Response(new Uint8Array(picture.data), {
      headers: { "Content-Type": picture.contentType, "Cache-Control": cache, "X-Content-Type-Options": "nosniff" },
    });
  }
  const [player] = await db.select({ displayName: players.displayName }).from(players).where(eq(players.id, id));
  if (!player) return new Response("Not found", { status: 404 });
  return new Response(initialsAvatarSvg(player.displayName), {
    headers: {
      "Content-Type": "image/svg+xml",
      // The stand-in never carries the picture's version, so it is always rechecked soon.
      "Cache-Control": `private, max-age=${UNVERSIONED_CACHE_SECONDS}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}
