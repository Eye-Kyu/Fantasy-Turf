"use client";

import { Camera, ImagePlus } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { PHOTOS } from "@/lib/constants";

/** Longest side the phone sends; the server shrinks again to PHOTOS.FULL_SIZE. */
const SEND_SIZE = PHOTOS.FULL_SIZE;

/**
 * Shrinks a photo on the phone before sending (camera photos are often 5-10 MB, and a
 * pitch has poor signal): upright by its EXIF orientation, long side SEND_SIZE, JPEG.
 */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, SEND_SIZE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode"))), "image/jpeg", 0.85));
}

/**
 * Add a photo to the gameweek: choose or take one, say who is in it and add a caption.
 * The preview shows at once; the photo is shrunk on the phone, then sent.
 */
export function PhotoUpload({ gameweekId, people, action }: {
  gameweekId: string;
  /** Who can be tagged (those who said they were going). */
  people: readonly { playerId: string; name: string }[];
  action: (formData: FormData) => Promise<void>;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [tags, setTags] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [sending, startSending] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const caption = useRef<HTMLInputElement>(null);

  function reset() {
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setTags(new Set());
    if (file.current) file.current.value = "";
    if (caption.current) caption.current.value = "";
  }

  return (
    <form
      className="photo-upload"
      onSubmit={(event) => {
        event.preventDefault();
        const chosen = file.current?.files?.[0];
        if (!chosen) return;
        setFailed(false);
        startSending(async () => {
          const data = new FormData();
          data.set("gameweekId", gameweekId);
          data.set("caption", caption.current?.value ?? "");
          for (const id of tags) data.append("playerIds", id);
          try {
            data.set("photo", await shrink(chosen), "photo.jpg");
          } catch {
            setFailed(true);
            return;
          }
          reset();
          // The action redirects back with a notice (or the reason it refused the photo).
          await action(data);
        });
      }}
    >
      <label className="photo-pick button ghost">
        <ImagePlus aria-hidden="true" />{preview ? "Choose another" : "Add a photo"}
        <input
          ref={file}
          type="file"
          accept="image/*"
          className="visually-hidden"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            if (preview) URL.revokeObjectURL(preview);
            setPreview(chosen ? URL.createObjectURL(chosen) : null);
          }}
        />
      </label>
      {preview && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="The photo you chose" className="photo-preview" />
          <label>Caption (optional)<input ref={caption} maxLength={PHOTOS.CAPTION_MAX_LENGTH} placeholder="Full time, Team B celebrating" /></label>
          {people.length > 0 && (
            <fieldset className="photo-tags">
              <legend>Who&rsquo;s in it?</legend>
              {people.map((p) => {
                const on = tags.has(p.playerId);
                return (
                  <button
                    key={p.playerId}
                    type="button"
                    className={`prop-tag${on ? " mine" : ""}`}
                    aria-pressed={on}
                    disabled={!on && tags.size >= PHOTOS.MAX_TAGS}
                    onClick={() => setTags((current) => {
                      const next = new Set(current);
                      if (next.has(p.playerId)) next.delete(p.playerId);
                      else next.add(p.playerId);
                      return next;
                    })}
                  >
                    {p.name}
                  </button>
                );
              })}
            </fieldset>
          )}
          <div className="row-actions">
            <button type="submit" disabled={sending} aria-busy={sending}><Camera aria-hidden="true" />{sending ? "Sending…" : "Post photo"}</button>
            <button type="button" className="ghost" onClick={reset} disabled={sending}>Cancel</button>
          </div>
        </>
      )}
      {sending && !preview && <p className="muted" role="status">Sending your photo…</p>}
      {failed && <p className="notice error" role="alert">That photo couldn&rsquo;t be sent. Try a JPG or PNG, or try again with a better signal.</p>}
    </form>
  );
}
