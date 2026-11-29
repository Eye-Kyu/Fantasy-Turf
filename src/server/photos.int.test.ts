import { eq } from "drizzle-orm";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { notifications } from "@/db/schema";
import { PHOTOS } from "@/lib/constants";
import { PictureError } from "./errors";
import { early, playTime, setupMatch } from "./match-test-utils";
import { addPhoto, getPhotoImage, listPhotos, removePhoto } from "./photos";
import { withRollback } from "./test-utils";

const jpeg = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 20, g: 120, b: 60 } } }).jpeg().toBuffer();

describe("game-day photos", () => {
  it("open at the lock, are shrunk to WebP with a thumbnail, tag and notify players", () =>
    withRollback(async (db) => {
      const s = await setupMatch(db);
      const upload = await jpeg(3000, 2000);
      await expect(addPhoto(db, s.a1.actor, { gameweekId: s.gameweek.id, playerIds: [] }, upload, early)).rejects.toMatchObject({ code: "photo-closed" });

      const id = await addPhoto(db, s.a1.actor, { gameweekId: s.gameweek.id, caption: "  Full time  ", playerIds: [s.a1.playerId, s.b1.playerId] }, upload, playTime);
      const [photo] = await listPhotos(db, { gameweekId: s.gameweek.id, limit: 10 });
      expect(photo).toMatchObject({ id, caption: "Full time", width: PHOTOS.FULL_SIZE, height: Math.round(PHOTOS.FULL_SIZE * 2 / 3), uploader: { name: "A1" } });
      expect(photo!.tagged.map((t) => t.name)).toEqual(["A1", "B1"]);
      const full = await sharp((await getPhotoImage(db, id, "full"))!).metadata();
      const thumb = await sharp((await getPhotoImage(db, id, "thumb"))!).metadata();
      expect([full.format, full.width]).toEqual(["webp", PHOTOS.FULL_SIZE]);
      expect([thumb.width, thumb.height]).toEqual([PHOTOS.THUMB_SIZE, PHOTOS.THUMB_SIZE]);

      const b1Told = await db.select({ text: notifications.text }).from(notifications).where(eq(notifications.userId, s.b1.actor.userId));
      expect(b1Told.map((n) => n.text)).toContain("A1 tagged you in a photo from Gameweek 1");
      const a1Told = await db.select({ kind: notifications.kind }).from(notifications).where(eq(notifications.userId, s.a1.actor.userId));
      expect(a1Told.filter((n) => n.kind === "photo-tag")).toHaveLength(0); // not for tagging yourself
    }));

  it("refuses non-images, caps uploads per person, and only the uploader or an organizer removes", () =>
    withRollback(async (db) => {
      const s = await setupMatch(db);
      await expect(addPhoto(db, s.a1.actor, { gameweekId: s.gameweek.id, playerIds: [] }, Buffer.from("not a picture"), playTime)).rejects.toBeInstanceOf(PictureError);
      const small = await jpeg(400, 300);
      const ids: string[] = [];
      for (let i = 0; i < PHOTOS.PER_USER_PER_GAMEWEEK; i++) ids.push(await addPhoto(db, s.a1.actor, { gameweekId: s.gameweek.id, playerIds: [] }, small, playTime));
      await expect(addPhoto(db, s.a1.actor, { gameweekId: s.gameweek.id, playerIds: [] }, small, playTime)).rejects.toMatchObject({ code: "photo-limit" });

      await expect(removePhoto(db, s.b1.actor, ids[0]!)).rejects.toMatchObject({ code: "photo-not-yours" });
      await removePhoto(db, s.organizer.actor, ids[0]!);
      await removePhoto(db, s.a1.actor, ids[1]!);
      expect(await listPhotos(db, { gameweekId: s.gameweek.id, limit: 20 })).toHaveLength(PHOTOS.PER_USER_PER_GAMEWEEK - 2);
      expect(await getPhotoImage(db, ids[0]!, "thumb")).toBeNull();
      await addPhoto(db, s.a1.actor, { gameweekId: s.gameweek.id, playerIds: [] }, small, playTime); // room again
    }));
});
