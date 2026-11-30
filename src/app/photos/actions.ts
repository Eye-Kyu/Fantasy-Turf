"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { getDb } from "@/db/client";
import { PHOTOS } from "@/lib/constants";
import { requireUser, toActor } from "@/server/current-user";
import { ForbiddenError, NotFoundError, PictureError, SocialError } from "@/server/errors";
import { addPhoto, removePhoto, setGroupPhoto } from "@/server/photos";
import { runPushWork } from "@/server/push-runner";

const photoFields = z.object({
  gameweekId: z.uuid(),
  caption: z.string().trim().max(PHOTOS.CAPTION_MAX_LENGTH).optional(),
  playerIds: z.array(z.uuid()).max(PHOTOS.MAX_TAGS),
});

/** Adds a photo to a gameweek's wall (the browser has already shrunk it, see photo-upload.tsx). */
export async function uploadPhotoAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const parsed = photoFields.safeParse({ gameweekId: formData.get("gameweekId"), caption: formData.get("caption") ?? undefined, playerIds: formData.getAll("playerIds") });
  if (!parsed.success) redirect("/gameweeks?error=invalid");
  const page = `/gameweeks/${parsed.data.gameweekId}`;
  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) redirect(`${page}?error=picture-invalid#photos`);
  if (file.size > PHOTOS.MAX_UPLOAD_BYTES) redirect(`${page}?error=picture-too-large#photos`);
  try {
    await addPhoto(getDb(), toActor(user), parsed.data, Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof PictureError) redirect(`${page}?error=picture-${error.code}#photos`);
    if (error instanceof SocialError) redirect(`${page}?error=${error.code}#photos`);
    if (error instanceof NotFoundError) redirect("/gameweeks?error=invalid");
    throw error;
  }
  after(() => runPushWork().catch((error) => console.error("Push delivery failed", error)));
  revalidatePath(page);
  redirect(`${page}?saved=photo#photos`);
}

/** Takes a photo down (its uploader or an organizer). */
export async function removePhotoAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = z.uuid().safeParse(formData.get("photoId"));
  if (!id.success) redirect("/gameweeks?error=invalid");
  let gameweekId: string;
  try {
    gameweekId = await removePhoto(getDb(), toActor(user), id.data);
  } catch (error) {
    if (error instanceof SocialError) redirect(`/talk/photo/${id.data}?error=${error.code}`);
    if (error instanceof NotFoundError) redirect("/gameweeks?error=invalid");
    throw error;
  }
  revalidatePath(`/gameweeks/${gameweekId}`);
  redirect(`/gameweeks/${gameweekId}?saved=photo-removed#photos`);
}

/** Makes a photo its gameweek's group photo, or stops it being one (organizers). */
export async function groupPhotoAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const parsed = z.object({ photoId: z.uuid(), on: z.enum(["1", "0"]) }).safeParse({ photoId: formData.get("photoId"), on: formData.get("on") });
  if (!parsed.success) redirect("/gameweeks?error=invalid");
  const { photoId, on } = parsed.data;
  let gameweekId: string;
  try {
    gameweekId = await setGroupPhoto(getDb(), toActor(user), photoId, on === "1");
  } catch (error) {
    if (error instanceof ForbiddenError) redirect(`/talk/photo/${photoId}?error=forbidden`);
    if (error instanceof NotFoundError) redirect("/gameweeks?error=invalid");
    throw error;
  }
  revalidatePath(`/gameweeks/${gameweekId}`);
  redirect(`/gameweeks/${gameweekId}?saved=${on === "1" ? "group-photo" : "group-photo-cleared"}`);
}
