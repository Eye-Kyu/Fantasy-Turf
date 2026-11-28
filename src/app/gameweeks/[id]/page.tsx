import { CircleCheck, ClipboardList, Hand, ListChecks, Megaphone, UserCheck, Users } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { can } from "@/lib/auth/permissions";
import { areRsvpsOpen, teamsLockAt } from "@/lib/gameweek";
import { rsvpReminderText, whatsappShareUrl } from "@/lib/share";
import { formatCountdown, formatKickoff } from "@/lib/time";
import { getGameweek, getOwnRsvp, listAttendance, listAttendanceAudit } from "@/server/calendar";
import { getGameDayChecklist } from "@/server/gameday";
import { requireUser, toActor } from "@/server/current-user";
import { getGameweekRecap } from "@/server/recap";
import { getVoteView } from "@/server/social";
import { GameweekNav, Notices } from "../../components";
import { siteUrl } from "../../site-url";
import { CopyButton } from "./teams/copy-button";
import { attendanceAction, markAllHereAction, rsvpAction } from "../actions";
import { GameweekRecapCard, PlayerOfWeekVote, VOTE_NOTICES } from "./social";

const RSVP_LABEL = { GOING: "Going", NOT_GOING: "Not going", NO_RESPONSE: "No response" } as const;
const CHANGE_LABEL: Record<string, string> = { ...RSVP_LABEL, ATTENDED: "here", ABSENT: "not here" };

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
  const [checklist, changes] = isOrganizer ? await Promise.all([getGameDayChecklist(db, id, now), listAttendanceAudit(db, id)]) : [[], []];
  const lockAt = teamsLockAt(gameweek.kickoffAt);
  const countdown = formatCountdown(lockAt, now);
  const missing = attendance.filter((p) => p.rsvp === "NO_RESPONSE").map((p) => p.displayName);
  const reminder = rsvpReminderText({
    gameweekNumber: gameweek.number, closes: formatKickoff(lockAt), going, missing,
    url: (await siteUrl(`/gameweeks/${id}`)) ?? undefined,
  });
  const goingNotHere = attendance.filter((p) => p.rsvp === "GOING" && !p.attended).length;

  return (
    <main>
      <section className="band">
        <h1>Gameweek {gameweek.number}</h1>
        <p>{gameweek.seasonName}</p>
        <dl className="band-figures">
          <div><dt>Kick-off</dt><dd className="lead">{formatKickoff(gameweek.kickoffAt)}</dd></div>
          <div><dt>Going</dt><dd>{going}</dd></div>
        </dl>
        <p>{open ? <>RSVPs close {formatKickoff(lockAt)}{countdown && <> <span className={`status ${now.getTime() > lockAt.getTime() - 24 * 3600_000 ? "soon" : "next"}`}>in {countdown}</span></>}</> : "RSVPs are closed."}</p>
      </section>
      <GameweekNav gameweekId={id} current="" />
      <Notices error={error && !VOTE_NOTICES.has(error) ? error : undefined} saved={saved && !VOTE_NOTICES.has(saved) ? saved : undefined} />

      {isOrganizer && (
        <section className="card" aria-labelledby="checklist-head">
          <h2 id="checklist-head"><ListChecks aria-hidden="true" />Game day</h2>
          <ol className="checklist">
            {checklist.map((step) => (
              <li key={step.key} className={`step-${step.state}`}>
                <span className="step-mark" aria-hidden="true">{step.state === "done" ? <CircleCheck /> : null}</span>
                <span className="row-main">
                  <span className="row-title">{step.label}{step.state === "now" && <span className="visually-hidden"> (next step)</span>}</span>
                  <span className="meta">{step.detail}</span>
                </span>
                {step.state === "now" && step.path && <Link href={`/gameweeks/${id}${step.path}`} className="button small ghost">Open</Link>}
              </li>
            ))}
          </ol>
        </section>
      )}

      {isOrganizer && open && (
        <section className="card" aria-labelledby="remind-head">
          <h2 id="remind-head"><Megaphone aria-hidden="true" />Nudge the group</h2>
          <p className="muted">{missing.length === 0 ? "Everyone has answered." : `${missing.length} still to answer. Paste this into the WhatsApp group.`}</p>
          <textarea readOnly rows={Math.min(8, reminder.split("\n").length + 1)} value={reminder} aria-label="Reminder message" />
          <div className="row-actions">
            <CopyButton text={reminder} />
            <a href={whatsappShareUrl(reminder)} target="_blank" rel="noopener noreferrer">Open in WhatsApp</a>
          </div>
        </section>
      )}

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
        <div className="section-head">
          <h2><Users aria-hidden="true" />Players</h2>
          {isOrganizer && kickedOff && goingNotHere > 0 && (
            <form action={markAllHereAction}>
              <input type="hidden" name="gameweekId" value={id} />
              <button type="submit" className="small"><UserCheck aria-hidden="true" />Mark all {goingNotHere} going as here</button>
            </form>
          )}
        </div>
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
                      {player.attended ? <><CircleCheck aria-hidden="true" />Here</> : "Mark here"}
                    </button>
                  </form>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {isOrganizer && changes.length > 0 && (
        <section className="card" aria-labelledby="changes-head">
          <h2 id="changes-head"><ClipboardList aria-hidden="true" />Changes by organizers</h2>
          <ul className="plain">
            {changes.map((c) => (
              <li key={c.id}>
                <span className="row-main">
                  <span className="row-title">{c.playerName}: {CHANGE_LABEL[c.before] ?? c.before} to {CHANGE_LABEL[c.after] ?? c.after}</span>
                  <span className="meta">{c.field === "RSVP" ? "RSVP" : "Attendance"}, by {c.actorName}</span>
                </span>
                <span className="meta">{formatKickoff(c.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
