/**
 * Serves a game-day photo to signed-in users: `?size=thumb` for the photo wall, the full
 * image otherwise. A photo never changes once added, so it is cached for good; a removed
 * one answers 404.
 */
import { z } from "zod";
import { getDb } from "@/db/client";
import { getCurrentUser } from "@/server/current-user";
import { getPhotoImage } from "@/server/photos";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });
  const size = new URL(request.url).searchParams.get("size") === "thumb" ? "thumb" : "full";
  const data = await getPhotoImage(getDb(), id, size);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
