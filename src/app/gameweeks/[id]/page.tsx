import { Hand, Users } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { can } from "@/lib/auth/permissions";
import { areRsvpsOpen, teamsLockAt } from "@/lib/gameweek";
import { formatKickoff } from "@/lib/time";
import { getGameweek, getOwnRsvp, listAttendance } from "@/server/calendar";
import { requireUser, toActor } from "@/server/current-user";
import { getGameweekRecap } from "@/server/recap";
import { getVoteView } from "@/server/social";
import { GameweekNav, Notices } from "../../components";
import { siteUrl } from "../../site-url";
import { attendanceAction, rsvpAction } from "../actions";
import { GameweekRecapCard, PlayerOfWeekVote, VOTE_NOTICES } from "./social";

const RSVP_LABEL = { GOING: "Going", NOT_GOING: "Not going", NO_RESPONSE: "No response" } as const;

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
  const going = attendance.filter((p) => p.rsvp === "GOING").length;
  // The vote and the recap only mean something once the gameweek has kicked off.
  const kickedOff = now.getTime() >= gameweek.kickoffAt.getTime();
  const [vote, recap] = kickedOff ? [await getVoteView(db, id, toActor(user), now), await getGameweekRecap(db, id, now)] : [null, null];
  const pageUrl = kickedOff ? ((await siteUrl(`/gameweeks/${id}`)) ?? undefined) : undefined;

  return (
    <main>
      <section className="band">
        <h1>Gameweek {gameweek.number}</h1>
        <p>{gameweek.seasonName}</p>
        <dl className="band-figures">
          <div><dt>Kick-off</dt><dd className="lead">{formatKickoff(gameweek.kickoffAt)}</dd></div>
          <div><dt>Going</dt><dd>{going}</dd></div>
        </dl>
        <p>{open ? `RSVPs close ${formatKickoff(teamsLockAt(gameweek.kickoffAt))}.` : "RSVPs are closed."}</p>
      </section>
      <GameweekNav gameweekId={id} current="" />
      <Notices error={error && !VOTE_NOTICES.has(error) ? error : undefined} saved={saved && !VOTE_NOTICES.has(saved) ? saved : undefined} />

      {recap && <GameweekRecapCard gameweekId={id} recap={recap} url={pageUrl} />}
      {vote && <PlayerOfWeekVote gameweekId={id} vote={vote} ownPlayerId={user.playerId} error={error} saved={saved} />}

      {user.playerId && (
        <section className="card">
          <h2><Hand aria-hidden="true" />Are you playing?</h2>
          <p className="muted">Your answer: <strong>{RSVP_LABEL[mine]}</strong></p>
          {open ? (
            <div className="row-actions">
              {(["GOING", "NOT_GOING"] as const).map((status) => (
                <form key={status} action={rsvpAction}>
                  <input type="hidden" name="gameweekId" value={id} />
                  <input type="hidden" name="status" value={status} />
                  <button type="submit" className={mine === status ? "" : "ghost"}>{RSVP_LABEL[status]}</button>
                </form>
              ))}
            </div>
          ) : (
            <p className="muted">Need to change it? Ask an organizer.</p>
          )}
        </section>
      )}

      <section className="card">
        <h2><Users aria-hidden="true" />Players</h2>
        <ul className="plain">
          {attendance.map((player) => (
            <li key={player.playerId}>
              <span className="row-main">
                <span className="row-title">{player.displayName}</span>
                <span className="meta">{RSVP_LABEL[player.rsvp]}{player.attended ? ", attended" : ""}</span>
              </span>
              {isOrganizer && (
                <span className="row-actions">
                  {(["GOING", "NOT_GOING"] as const).map((status) => (
                    <form key={status} action={rsvpAction}>
                      <input type="hidden" name="gameweekId" value={id} />
                      <input type="hidden" name="playerId" value={player.playerId} />
                      <input type="hidden" name="status" value={status} />
                      <button type="submit" className={`small ${player.rsvp === status ? "" : "ghost"}`}>{RSVP_LABEL[status]}</button>
                    </form>
                  ))}
                  <form action={attendanceAction}>
                    <input type="hidden" name="gameweekId" value={id} />
                    <input type="hidden" name="playerId" value={player.playerId} />
                    <input type="hidden" name="attended" value={String(!player.attended)} />
                    <button type="submit" className={`small ${player.attended ? "" : "ghost"}`}>
                      {player.attended ? "Here ✓" : "Mark here"}
                    </button>
                  </form>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
