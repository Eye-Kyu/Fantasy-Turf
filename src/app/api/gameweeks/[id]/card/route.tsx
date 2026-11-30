/**
 * A shareable "Gameweek in review" card (PNG) for the WhatsApp group: every result and
 * the highlights from the recap. Signed-in users only. No emoji: next/og would fetch a
 * font from the internet to draw them.
 */
import { ImageResponse } from "next/og";
import { z } from "zod";
import { getDb } from "@/db/client";
import { CARD } from "@/lib/card-colors";
import { recapHighlights } from "@/lib/share";
import { getCurrentUser } from "@/server/current-user";
import { groupPhotoBackground } from "@/server/photos";
import { NotFoundError } from "@/server/errors";
import { getGameweekRecap } from "@/server/recap";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Not found", { status: 404 });

  let recap;
  try {
    recap = await getGameweekRecap(getDb(), id);
  } catch (error) {
    if (error instanceof NotFoundError) return new Response("Not found", { status: 404 });
    throw error;
  }
  const highlights = recapHighlights(recap).slice(0, 6);
  // The group photo, darkened, sits behind the result when the gameweek has one.
  const photo = await groupPhotoBackground(getDb(), id, 1080);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: CARD.field, ...(photo ? { backgroundImage: `url(${photo})`, backgroundSize: "1080px 1080px" } : {}), color: CARD.ink }}>
        <div style={{ fontSize: 34, opacity: 0.8 }}>{recap.final ? "Turf Gong" : "Turf Gong · provisional"}</div>
        <div style={{ fontSize: 76, fontWeight: 700, color: CARD.signal, marginTop: 8 }}>{`Gameweek ${recap.gameweekNumber} in review`}</div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 40, fontSize: 40, fontWeight: 700 }}>
          {recap.results.map((r) => {
            const [a, b] = r.teams;
            return <div key={r.matchNumber}>{a && b ? `${a.name} ${a.goals} - ${b.goals} ${b.name}` : `Match ${r.matchNumber}`}</div>;
          })}
        </div>
        <div style={{ display: "flex", flexDirection: "column", marginTop: 40, fontSize: 32 }}>
          {highlights.map((h) => (
            <div key={h.label} style={{ display: "flex", marginTop: 14 }}>
              <div style={{ width: 360, opacity: 0.75 }}>{h.label}</div>
              <div style={{ flex: 1, fontWeight: 700 }}>{h.text}</div>
            </div>
          ))}
        </div>
      </div>
    ),
    { width: 1080, height: 1080 },
  );
}
