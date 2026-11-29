import Link from "next/link";
import { LogOut, Share2 } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { playerCardHref } from "@/lib/links";
import { whatsappShareUrl } from "@/lib/share";
import { requireUser, toActor } from "@/server/current-user";
import { NotFoundError, SocialError } from "@/server/errors";
import { getLeagueTable } from "@/server/leagues";
import { inArray } from "drizzle-orm";
import { players } from "@/db/schema";
import { Avatar, Notices, Rank } from "../../../components";
import { CopyButton } from "../../../gameweeks/[id]/teams/copy-button";
import { siteUrl } from "../../../site-url";
import { leaveLeagueAction } from "../../actions";

/** A mini-league's table, for its members, with the code and link to invite more. */
export default async function LeaguePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; saved?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { error, saved } = await searchParams;
  const db = getDb();
  let view;
  try {
    view = await getLeagueTable(db, toActor(user), id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    if (e instanceof SocialError) redirect("/fantasy?tab=points&error=league-not-member#leagues");
    throw e;
  }
  const { league, table, members } = view;
  const people = table.length === 0 ? [] : await db.select({ userId: players.userId, id: players.id }).from(players).where(inArray(players.userId, table.map((r) => r.userId)));
  const faces = new Map(people.map((p) => [p.userId, p.id]));
  const joinUrl = (await siteUrl(`/fantasy/leagues/join/${league.code}`)) ?? `/fantasy/leagues/join/${league.code}`;
  const invite = `Join my Turf Gong mini-league "${league.name}": ${joinUrl} (or enter the code ${league.code} on the Fantasy page).`;

  return (
    <main>
      <header className="page-head">
        <Link href="/fantasy?tab=points#leagues" className="crumb">My leagues</Link>
        <h1>{league.name}</h1>
        <p>{members} member{members === 1 ? "" : "s"}. Code <strong className="league-code">{league.code}</strong></p>
      </header>
      <Notices error={error} saved={saved} />
      <div className="row-actions">
        <CopyButton text={invite} label="Copy invite" />
        <a href={whatsappShareUrl(invite)} target="_blank" rel="noopener noreferrer" className="button ghost"><Share2 aria-hidden="true" />Invite on WhatsApp</a>
      </div>
      {table.length === 0 ? (
        <div className="empty"><p>No one here has a fantasy squad yet.</p></div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th scope="col">#</th><th scope="col">Manager</th><th scope="col" className="num">Last GW</th><th scope="col" className="num">Total</th></tr></thead>
            <tbody>
              {table.map((r, i) => {
                const playerId = faces.get(r.userId);
                return (
                  <tr key={r.squadId} className={r.userId === user.userId ? "me" : undefined}>
                    <td><Rank n={i + 1} /></td>
                    <td>{playerId ? <Link href={playerCardHref(playerId)} scroll={false} className="person"><Avatar playerId={playerId} name={r.manager} />{r.manager}</Link> : r.manager}</td>
                    <td className="num">{r.lastGameweek ?? "–"}</td>
                    <td className="num"><strong>{r.total}</strong></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <form action={leaveLeagueAction}>
        <input type="hidden" name="leagueId" value={league.id} />
        <button type="submit" className="small ghost"><LogOut aria-hidden="true" />Leave the league</button>
      </form>
    </main>
  );
}
