import { CircleCheck, ClipboardCheck, Hand, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { can } from "@/lib/auth/permissions";
import { areRsvpsOpen, teamsLockAt } from "@/lib/gameweek";
import { formatCountdown, formatKickoff } from "@/lib/time";
import { getGameweek, getOwnRsvp, listAttendance } from "@/server/calendar";
import { requireUser, toActor } from "@/server/current-user";
import { getGameweekRecap } from "@/server/recap";
import { getGoalVoteView, getVoteView } from "@/server/social";
import { getGameweekPredictions } from "@/server/predictions";
import { PredictionsCard } from "./predictions";
import { listPhotos } from "@/server/photos";
import { PhotoWall } from "../../photos/photo-wall";
import { playerCardHref } from "@/lib/links";
import { getTalk, listMentionables } from "@/server/talk";
import { Avatar, GameweekNav, Notices } from "../../components";
import { Talk } from "../../social/talk";
import { siteUrl } from "../../site-url";
import { rsvpAction } from "../actions";
import { RsvpButtons } from "../../instant";
import { isGoing, RSVP_LABEL } from "@/lib/domain";
import { GameweekRecapCard, GoalOfWeekVote, PlayerOfWeekVote, VOTE_NOTICES } from "./social";


export default async function GameweekPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { error, saved } = await searchParams;

  const db = getDb();
  const gameweek = await getGameweek(db, id);
  if (!gameweek) notFound();

  const now = new Date();
  const open = areRsvpsOpen(gameweek.kickoffAt, now);
  const mine = await getOwnRsvp(db, user.userId, id);
  const attendance = await listAttendance(db, id);
  const isOrganizer = can(user.role, "confirmAttendance");
  const going = attendance.filter((p) => isGoing(p.rsvp)).length;
  // The vote and the recap only mean something once the gameweek has kicked off.
  const kickedOff = now.getTime() >= gameweek.kickoffAt.getTime();
  const [vote, recap] = kickedOff ? [await getVoteView(db, id, toActor(user), now), await getGameweekRecap(db, id, now)] : [null, null];
  const pageUrl = kickedOff ? ((await siteUrl(`/gameweeks/${id}`)) ?? undefined) : undefined;
  const lockAt = teamsLockAt(gameweek.kickoffAt);
  const countdown = formatCountdown(lockAt, now);
  const predictions = await getGameweekPredictions(db, id, toActor(user), now);
  const goalVote = kickedOff ? await getGoalVoteView(db, id, toActor(user), now) : null;
  const photos = await listPhotos(db, { gameweekId: id, limit: 60 });
  const groupPhoto = photos.find((p) => p.isGroupPhoto);
  const talk = await getTalk(db, { type: "GAMEWEEK", id }, toActor(user));
  const people = await listMentionables(db);

  return (
    <main>
      <section className="band">
        <h1>Gameweek {gameweek.number}</h1>
        <p>{gameweek.seasonName}</p>
        <dl className="band-figures">
          <div><dt>Kick-off</dt><dd className="lead">{formatKickoff(gameweek.kickoffAt)}</dd></div>
          <div><dt>Going</dt><dd>{going}</dd></div>
        </dl>
        {isOrganizer && <Link href={`/gameweeks/${id}/run`} className="button band-action"><ClipboardCheck aria-hidden="true" />Run game day</Link>}
        <p>{open ? <>RSVPs close {formatKickoff(lockAt)}{countdown && <> <span className={`status ${now.getTime() > lockAt.getTime() - 24 * 3600_000 ? "soon" : "next"}`}>in {countdown}</span></>}</> : "RSVPs are closed."}</p>
      </section>
      <GameweekNav gameweekId={id} current="" organizer={isOrganizer} />
      {groupPhoto && (
        <figure className="group-photo">
          <Link href={`/talk/photo/${groupPhoto.id}`} scroll={false}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/photos/${groupPhoto.id}`} alt={groupPhoto.caption ?? `The Gameweek ${gameweek.number} group photo`} width={groupPhoto.width} height={groupPhoto.height} decoding="async" />
          </Link>
          {groupPhoto.caption && <figcaption className="meta">{groupPhoto.caption}</figcaption>}
        </figure>
      )}
      <Notices error={error && !VOTE_NOTICES.has(error) ? error : undefined} saved={saved && !VOTE_NOTICES.has(saved) ? saved : undefined} />

      {recap && <GameweekRecapCard gameweekId={id} recap={recap} url={pageUrl} />}
      {vote && <PlayerOfWeekVote gameweekId={id} vote={vote} ownPlayerId={user.playerId} error={error} saved={saved} />}
      {goalVote && <GoalOfWeekVote gameweekId={id} vote={goalVote} ownUserId={user.userId} />}

      {user.playerId && (
        <section className="card">
          <h2><Hand aria-hidden="true" />Are you playing?</h2>
          {open ? (
            <RsvpButtons gameweekId={id} status={mine} action={rsvpAction} />
          ) : (
            <p className="muted">Your answer: <strong>{RSVP_LABEL[mine]}</strong>. Need to change it? Ask an organizer.</p>
          )}
        </section>
      )}

      <PredictionsCard gameweekId={id} open={predictions.open} matches={predictions.matches} />

      <section className="card" aria-labelledby="players-head">
        <h2 id="players-head"><Users aria-hidden="true" />Who&rsquo;s coming</h2>
        {(["GOING", "GOING_LATE", "NO_RESPONSE", "NOT_GOING"] as const).map((status) => {
          const group = attendance.filter((p) => p.rsvp === status);
          if (group.length === 0) return null;
          return (
            <div key={status} className="who-group">
              <h3 className="meta">{RSVP_LABEL[status]} ({group.length})</h3>
              <ul className="who-list">
                {group.map((player) => (
                  <li key={player.playerId}>
                    <Link href={playerCardHref(player.playerId)} scroll={false} className="person">
                      <Avatar playerId={player.playerId} name={player.displayName} />
                      <span>{player.displayName}{player.attended && <CircleCheck aria-label="attended" className="attended-mark" />}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>

      <PhotoWall
        gameweekId={id}
        photos={photos}
        open={!open}
        people={attendance.filter((p) => isGoing(p.rsvp)).map((p) => ({ playerId: p.playerId, name: p.displayName }))}
      />

      <Talk target={{ type: "GAMEWEEK", id }} talk={talk} page={`/gameweeks/${id}`} people={people} title="Talk" placeholder="Talk about the week…" />
    </main>
  );
}
