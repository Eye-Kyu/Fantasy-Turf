import Link from "next/link";
import { Images } from "lucide-react";
import type { PhotoSummary } from "@/server/photos";
import { uploadPhotoAction } from "./actions";
import { PhotoUpload } from "./photo-upload";

/**
 * A gameweek's photos as a grid of thumbnails (each opens its own talk as a sheet), with
 * the way to add one once the teams are locked.
 */
export function PhotoWall({ gameweekId, photos, open, people }: {
  gameweekId: string;
  photos: PhotoSummary[];
  /** Whether photos can be added yet (teams locked). */
  open: boolean;
  people: readonly { playerId: string; name: string }[];
}) {
  if (!open && photos.length === 0) return null;
  return (
    <section className="card" id="photos" aria-labelledby="photos-head">
      <h2 id="photos-head"><Images aria-hidden="true" />Photos</h2>
      {photos.length === 0 ? (
        <p className="muted">No photos yet. Got one from the pitch? Add it, and tag who&rsquo;s in it.</p>
      ) : (
        <ul className="photo-grid">
          {photos.map((p) => (
            <li key={p.id}>
              <Link href={`/talk/photo/${p.id}`} scroll={false} aria-label={p.caption ?? `Photo by ${p.uploader.name}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/photos/${p.id}?size=thumb`} alt="" width={240} height={240} loading="lazy" decoding="async" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {open && <PhotoUpload gameweekId={gameweekId} people={people} action={uploadPhotoAction} />}
    </section>
  );
}
