/**
 * Game-day photos: once a gameweek's teams are locked anyone signed in adds photos (with
 * who is in them), people react and comment on each, and tagged players are told. Images
 * are decoded and re-encoded with sharp (rotated upright, shrunk, WebP), which strips
 * metadata and refuses anything that is not an image. Social only.
 */
import { and, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import sharp from "sharp";
import type { DbExecutor } from "@/db/client";
import { gameweekPhotos, gameweeks, photoTags, players } from "@/db/schema";
import { can } from "@/lib/auth/permissions";
import { PHOTOS } from "@/lib/constants";
import { areTeamsLocked } from "@/lib/gameweek";
import { shirtName } from "@/lib/names";
import type { Actor } from "./actor";
import { NotFoundError, PictureError, SocialError } from "./errors";
import { notifyPlayers } from "./notifications";

/** Decodes, rotates and re-encodes an upload: a full-size copy and a thumbnail. */
async function encode(upload: Buffer) {
  try {
    const source = sharp(upload, { limitInputPixels: 60_000_000 }).rotate();
    const full = await source.clone().resize(PHOTOS.FULL_SIZE, PHOTOS.FULL_SIZE, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer({ resolveWithObject: true });
    const thumb = await source.clone().resize(PHOTOS.THUMB_SIZE, PHOTOS.THUMB_SIZE, { fit: "cover" }).webp({ quality: 70 }).toBuffer();
    return { image: full.data, width: full.info.width, height: full.info.height, thumbnail: thumb };
  } catch {
    throw new PictureError("invalid");
  }
}

/**
 * Adds a photo to a gameweek as the actor, tagging the given players.
 *
 * @throws SocialError "photo-closed" before the teams lock, "photo-limit" past
 *   PHOTOS.PER_USER_PER_GAMEWEEK; PictureError "too-large" or "invalid" for the file.
 */
export async function addPhoto(
  db: DbExecutor,
  actor: Actor,
  input: { gameweekId: string; caption?: string | null; playerIds: readonly string[] },
  upload: Buffer,
  now = new Date(),
): Promise<string> {
  const [gameweek] = await db.select({ number: gameweeks.number, kickoffAt: gameweeks.kickoffAt }).from(gameweeks).where(eq(gameweeks.id, input.gameweekId));
  if (!gameweek) throw new NotFoundError("Gameweek");
  if (!areTeamsLocked(gameweek.kickoffAt, now)) throw new SocialError("photo-closed", "Photos open when the teams lock");
  if (upload.length > PHOTOS.MAX_UPLOAD_BYTES) throw new PictureError("too-large");
  const [mine] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(gameweekPhotos)
    .where(and(eq(gameweekPhotos.gameweekId, input.gameweekId), eq(gameweekPhotos.uploaderId, actor.userId), isNull(gameweekPhotos.removedAt)));
  if ((mine?.n ?? 0) >= PHOTOS.PER_USER_PER_GAMEWEEK) throw new SocialError("photo-limit", "That's as many photos as you can add this gameweek");

  const encoded = await encode(upload);
  const caption = input.caption?.trim().slice(0, PHOTOS.CAPTION_MAX_LENGTH) || null;
  const [photo] = await db
    .insert(gameweekPhotos)
    .values({ gameweekId: input.gameweekId, uploaderId: actor.userId, caption, createdAt: now, ...encoded })
    .returning({ id: gameweekPhotos.id });
  const tagged = [...new Set(input.playerIds)].slice(0, PHOTOS.MAX_TAGS);
  const known = tagged.length === 0 ? [] : await db.select({ id: players.id }).from(players).where(inArray(players.id, tagged));
  if (known.length > 0) {
    await db.insert(photoTags).values(known.map((p) => ({ photoId: photo!.id, playerId: p.id })));
    const [uploader] = await db.select({ name: players.displayName }).from(players).where(eq(players.userId, actor.userId));
    const others = await db.select({ id: players.id }).from(players).where(and(inArray(players.id, known.map((k) => k.id)), sql`${players.userId} is distinct from ${actor.userId}`));
    await notifyPlayers(db, others.map((o) => o.id), {
      kind: "photo-tag", text: `${shirtName(uploader?.name ?? "Someone")} tagged you in a photo from Gameweek ${gameweek.number}`, href: `/talk/photo/${photo!.id}`,
    });
  }
  return photo!.id;
}

/**
 * Takes a photo down (softly). Its uploader may, and so may an organizer.
 *
 * @throws SocialError("photo-not-yours") for anyone else.
 */
export async function removePhoto(db: DbExecutor, actor: Actor, photoId: string, now = new Date()): Promise<string> {
  const [photo] = await db.select({ uploaderId: gameweekPhotos.uploaderId, gameweekId: gameweekPhotos.gameweekId }).from(gameweekPhotos).where(eq(gameweekPhotos.id, photoId));
  if (!photo) throw new NotFoundError("Photo");
  if (photo.uploaderId !== actor.userId && !can(actor.role, "moderateComments")) throw new SocialError("photo-not-yours", "Only the uploader or an organizer can remove a photo");
  await db.update(gameweekPhotos).set({ removedAt: now, removedById: actor.userId }).where(and(eq(gameweekPhotos.id, photoId), isNull(gameweekPhotos.removedAt)));
  return photo.gameweekId;
}

export interface PhotoSummary {
  id: string;
  gameweekId: string;
  gameweekNumber: number;
  width: number;
  height: number;
  caption: string | null;
  createdAt: Date;
  uploader: { userId: string; playerId: string | null; name: string };
  tagged: { playerId: string; name: string }[];
}

/** Photos (live ones), newest first: of one gameweek, before a moment, or one by id. */
export async function listPhotos(db: DbExecutor, q: { gameweekId?: string; before?: Date; id?: string; limit: number }): Promise<PhotoSummary[]> {
  const rows = await db
    .select({
      id: gameweekPhotos.id, gameweekId: gameweekPhotos.gameweekId, gameweekNumber: gameweeks.number, width: gameweekPhotos.width, height: gameweekPhotos.height,
      caption: gameweekPhotos.caption, createdAt: gameweekPhotos.createdAt, uploaderId: gameweekPhotos.uploaderId, uploaderPlayerId: players.id, uploaderName: players.displayName,
    })
    .from(gameweekPhotos)
    .innerJoin(gameweeks, eq(gameweeks.id, gameweekPhotos.gameweekId))
    .leftJoin(players, eq(players.userId, gameweekPhotos.uploaderId))
    .where(and(
      isNull(gameweekPhotos.removedAt),
      q.gameweekId ? eq(gameweekPhotos.gameweekId, q.gameweekId) : undefined,
      q.before ? lt(gameweekPhotos.createdAt, q.before) : undefined,
      q.id ? eq(gameweekPhotos.id, q.id) : undefined,
    ))
    .orderBy(desc(gameweekPhotos.createdAt))
    .limit(q.limit);
  const tags = rows.length === 0 ? [] : await db
    .select({ photoId: photoTags.photoId, playerId: players.id, name: players.displayName })
    .from(photoTags)
    .innerJoin(players, eq(players.id, photoTags.playerId))
    .where(inArray(photoTags.photoId, rows.map((r) => r.id)))
    .orderBy(players.displayName);
  return rows.map((r) => ({
    id: r.id, gameweekId: r.gameweekId, gameweekNumber: r.gameweekNumber, width: r.width, height: r.height, caption: r.caption, createdAt: r.createdAt,
    uploader: { userId: r.uploaderId, playerId: r.uploaderPlayerId, name: r.uploaderName ?? "Someone" },
    tagged: tags.filter((t) => t.photoId === r.id).map((t) => ({ playerId: t.playerId, name: t.name })),
  }));
}

/** The bytes of a live photo, full size or thumbnail, or null. */
export async function getPhotoImage(db: DbExecutor, photoId: string, size: "full" | "thumb") {
  const [row] = await db
    .select({ data: size === "full" ? gameweekPhotos.image : gameweekPhotos.thumbnail })
    .from(gameweekPhotos)
    .where(and(eq(gameweekPhotos.id, photoId), isNull(gameweekPhotos.removedAt)));
  return row?.data ?? null;
}

/** Who a photo belongs to and who is in it: told about comments on it. */
export async function photoAudience(db: DbExecutor, photoId: string): Promise<{ owners: (string | null)[] } | null> {
  const [photo] = await db.select({ uploaderId: gameweekPhotos.uploaderId }).from(gameweekPhotos).where(eq(gameweekPhotos.id, photoId));
  if (!photo) return null;
  const tagged = await db.select({ userId: players.userId }).from(photoTags).innerJoin(players, eq(players.id, photoTags.playerId)).where(eq(photoTags.photoId, photoId));
  return { owners: [photo.uploaderId, ...tagged.map((t) => t.userId)] };
}
