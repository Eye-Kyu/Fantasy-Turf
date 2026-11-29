import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { listSeasons } from "@/server/calendar";
import { getRecentForm } from "@/server/form";
import { getPictureVersion } from "@/server/pictures";
import { getPlayerProfile } from "@/server/players";
import { getSeasonTotals } from "@/server/points";
import { getPlayerProps } from "@/server/props";
import { PropBadges } from "./prop-badges";
import { getPlayerAchievements } from "@/server/achievements";
import { Badges } from "./badges";
import { Avatar, FormBars } from "../components";

/**
 * A player at a glance: face, rating, price, this season's goals, assists and points, and
 * recent form, with the way to the full profile. Opened as a sheet when a name is tapped.
 */
export async function PlayerCard({ playerId }: { playerId: string }) {
  if (!z.uuid().safeParse(playerId).success) notFound();
  const db = getDb();
  const profile = await getPlayerProfile(db, playerId);
  if (!profile) notFound();
  const version = await getPictureVersion(db, playerId);
  const [season] = await listSeasons(db);
  const totals = season ? (await getSeasonTotals(db, season.id)).find((row) => row.playerId === playerId) : undefined;
  const recent = season ? await getRecentForm(db, season.id) : null;
  const form = recent?.form.get(playerId) ?? [];
  const kudos = await getPlayerProps(db, playerId);
  const badges = await getPlayerAchievements(db, playerId);

  return (
    <div className="player-card">
      <div className="player-card-head">
        <Avatar playerId={playerId} name={profile.displayName} size="l" version={version} />
        <div>
          <p className="player-card-name">{profile.displayName}</p>
          {profile.traits.length > 0 && <p className="meta">{profile.traits.map((t) => t.name).join(" · ")}</p>}
        </div>
      </div>
      <dl className="player-card-figures">
        <div><dt>Goals</dt><dd>{totals?.goals ?? 0}</dd></div>
        <div><dt>Assists</dt><dd>{totals?.assists ?? 0}</dd></div>
        <div><dt>Points</dt><dd>{totals?.total ?? 0}</dd></div>
        <div><dt>Price</dt><dd>{profile.price}M</dd></div>
        <div><dt>Rating</dt><dd>{Math.round(profile.rating)}</dd></div>
        <div><dt>Streak</dt><dd>{profile.currentStreak}</dd></div>
      </dl>
      {form.length > 0 && recent && (
        <p className="player-card-form"><span className="meta">Form</span><FormBars points={form} gameweeks={recent.gameweeks} /></p>
      )}
      <Badges badges={badges} />
      <PropBadges props={kudos} />
      <Link href={`/players/${playerId}`} className="button ghost">Full profile<ChevronRight aria-hidden="true" /></Link>
    </div>
  );
}
