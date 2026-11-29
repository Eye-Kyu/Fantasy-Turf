import { ChevronRight, CircleCheck, ClipboardList, Flag, ListChecks, Megaphone, UserCheck, Users } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { can } from "@/lib/auth/permissions";
import { areRsvpsOpen, teamsLockAt } from "@/lib/gameweek";
import { rsvpReminderText, whatsappShareUrl } from "@/lib/share";
import { formatKickoff } from "@/lib/time";
import { getGameweek, listAttendance, listAttendanceAudit } from "@/server/calendar";
import { requireUser } from "@/server/current-user";
import { getGameDayChecklist } from "@/server/gameday";
import { getGameweekTeams } from "@/server/teams";
import { Avatar, GameweekNav, Notices } from "../../../components";
import { AttendedToggle, RsvpButtons } from "../../../instant";
import { siteUrl } from "../../../site-url";
import { attendanceAction, markAllHereAction, rsvpAction } from "../../actions";
import { CopyButton } from "../teams/copy-button";

const RSVP_LABEL = { GOING: "Going", NOT_GOING: "Not going", NO_RESPONSE: "No response" } as const;
const CHANGE_LABEL: Record<string, string> = { ...RSVP_LABEL, ATTENDED: "here", ABSENT: "not here" };

/**
 * Running a game day, for organizers: the checklist, the RSVP nudge, everyone's RSVP and
 * attendance, each match's review, and the record of changes. Players never see this;
 * their gameweek page shows only what is theirs.
 */
export default async function RunGameDayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  if (!can(user.role, "confirmAttendance")) redirect(`/gameweeks/${id}`);
  const { error, saved } = await searchParams;

  const db = getDb();
  const gameweek = await getGameweek(db, id);
  if (!gameweek) notFound();
  const now = new Date();
  const open = areRsvpsOpen(gameweek.kickoffAt, now);
  const kickedOff = now.getTime() >= gameweek.kickoffAt.getTime();
  const attendance = await listAttendance(db, id);
  const checklist = await getGameDayChecklist(db, id, now);
  const changes = await listAttendanceAudit(db, id);
  const matches = await getGameweekTeams(db, id);
  const going = attendance.filter((p) => p.rsvp === "GOING").length;
  const missing = attendance.filter((p) => p.rsvp === "NO_RESPONSE").map((p) => p.displayName);
  const goingNotHere = attendance.filter((p) => p.rsvp === "GOING" && !p.attended).length;
  const lockAt = teamsLockAt(gameweek.kickoffAt);
  const reminder = rsvpReminderText({
    gameweekNumber: gameweek.number, closes: formatKickoff(lockAt), going, missing,
    url: (await siteUrl(`/gameweeks/${id}`)) ?? undefined,
  });

  return (
    <main>
      <header className="page-head">
        <Link href={`/gameweeks/${id}`} className="crumb">Gameweek {gameweek.number}</Link>
        <h1>Run game day</h1>
        <p>Kick-off {formatKickoff(gameweek.kickoffAt)}{gameweek.lockedAt ? <span className="status done">Locked</span> : null}</p>
      </header>
      <GameweekNav gameweekId={id} current="/run" organizer />
      <Notices error={error} saved={saved} />

      <section className="card" aria-labelledby="checklist-head">
        <h2 id="checklist-head"><ListChecks aria-hidden="true" />Checklist</h2>
        <ol className="checklist">
          {checklist.map((step) => (
            <li key={step.key} className={`step-${step.state}`}>
              <span className="step-mark" aria-hidden="true">{step.state === "done" ? <CircleCheck /> : null}</span>
              <span className="row-main">
                <span className="row-title">{step.label}{step.state === "now" && <span className="visually-hidden"> (next step)</span>}</span>
                <span className="meta">{step.detail}</span>
              </span>
              {step.state === "now" && <Link href={`/gameweeks/${id}${step.path}`} className="button small ghost">Go</Link>}
            </li>
          ))}
        </ol>
      </section>

      {open && (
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

      {matches.length > 0 && (
        <section className="card" id="matches" aria-labelledby="matches-head">
          <h2 id="matches-head"><Flag aria-hidden="true" />Matches</h2>
          <ul className="plain">
            {matches.map((match) => (
              <li key={match.id}>
                <Link href={`/matches/${match.id}/review`} className="row-main row-link">
                  <span className="row-title">Match {match.number}: {match.teams.map((t) => t.name).join(" v ")}</span>
                  <span className="meta">Review events, man of the match, confirm</span>
                </Link>
                <ChevronRight aria-hidden="true" />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card" id="players" aria-labelledby="players-head">
        <div className="section-head">
          <h2 id="players-head"><Users aria-hidden="true" />RSVPs and attendance</h2>
          {kickedOff && goingNotHere > 0 && (
            <form action={markAllHereAction}>
              <input type="hidden" name="gameweekId" value={id} />
              <button type="submit" className="small"><UserCheck aria-hidden="true" />Mark all {goingNotHere} going as here</button>
            </form>
          )}
        </div>
        <ul className="plain">
          {attendance.map((player) => (
            <li key={player.playerId}>
              <span className="row-main person">
                <Avatar playerId={player.playerId} name={player.displayName} />
                <span>
                  <span className="row-title">{player.displayName}</span>
                  <span className="meta">{RSVP_LABEL[player.rsvp]}{player.attended ? ", attended" : ""}</span>
                </span>
              </span>
              <span className="row-actions">
                <RsvpButtons gameweekId={id} playerId={player.playerId} status={player.rsvp} action={rsvpAction} small labels={false} />
                <AttendedToggle gameweekId={id} playerId={player.playerId} attended={player.attended} action={attendanceAction} />
              </span>
            </li>
          ))}
        </ul>
      </section>

      {changes.length > 0 && (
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
