import Link from "next/link";
import { redirect } from "next/navigation";
import { targetHref } from "@/lib/social";
import { parseTalkParams, TalkThread } from "./thread";

/**
 * The thread behind one feed item that has no page of its own (a goal, a transfer, a fine),
 * loaded directly; from the feed the same link opens as a sheet (src/app/@sheet).
 * Matches and gameweeks keep their talk on their own pages.
 */
export default async function TalkPage({
  params,
  searchParams,
}: {
  params: Promise<{ type: string; id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const target = parseTalkParams(await params);
  const own = targetHref(target);
  if (!own.startsWith("/talk/")) redirect(own);
  const { error, saved } = await searchParams;
  return (
    <main className="narrow">
      <header className="page-head">
        <Link href="/" className="crumb">Home</Link>
        <h1>The talk</h1>
      </header>
      <TalkThread target={target} error={error} saved={saved} />
    </main>
  );
}
