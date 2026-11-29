import Link from "next/link";
import { LogIn } from "lucide-react";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/current-user";
import { findLeagueByCode } from "@/server/leagues";
import { joinLeagueAction } from "../../../actions";

/** Where an invite link lands: the league's name and one button to join it. */
export default async function JoinLeaguePage({ params }: { params: Promise<{ code: string }> }) {
  await requireUser();
  const { code } = await params;
  const league = /^[A-Za-z0-9]{4,10}$/.test(code) ? await findLeagueByCode(getDb(), code) : null;
  return (
    <main className="narrow">
      <header className="page-head">
        <Link href="/fantasy?tab=points#leagues" className="crumb">My leagues</Link>
        <h1>{league ? `Join ${league.name}` : "League not found"}</h1>
        <p>{league ? "A private fantasy table for a group of friends. Your squad's points count there as well as in the main table." : "This invite link doesn't match a league this season. Ask for a fresh one."}</p>
      </header>
      {league && (
        <form action={joinLeagueAction}>
          <input type="hidden" name="code" value={league.code} />
          <button type="submit"><LogIn aria-hidden="true" />Join the league</button>
        </form>
      )}
    </main>
  );
}
