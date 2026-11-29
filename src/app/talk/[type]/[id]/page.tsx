import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { SOCIAL_TARGETS } from "@/lib/domain";
import { targetHref } from "@/lib/social";
import { requireUser, toActor } from "@/server/current-user";
import { getFeedItem } from "@/server/feed";
import { getTalk, listMentionables } from "@/server/talk";
import { Notices } from "../../../components";
import { FeedCard } from "../../../feed/feed-card";
import { Talk } from "../../../social/talk";

const paramsSchema = z.object({ type: z.enum(SOCIAL_TARGETS.map((t) => t.toLowerCase()) as [string, ...string[]]), id: z.uuid() });

/**
 * The thread behind one feed item that has no page of its own (a goal, a transfer, a fine):
 * the item, its reactions and its comments. Matches and gameweeks keep their talk on their pages.
 */
export default async function TalkPage({
  params,
  searchParams,
}: {
  params: Promise<{ type: string; id: string }>;
  searchParams: Promise<{ error?: string; saved?: string }>;
}) {
  const user = await requireUser();
  const parsed = paramsSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const target = { type: parsed.data.type.toUpperCase() as (typeof SOCIAL_TARGETS)[number], id: parsed.data.id };
  const own = targetHref(target);
  if (!own.startsWith("/talk/")) redirect(own);
  const { error, saved } = await searchParams;

  const db = getDb();
  const item = await getFeedItem(db, target, toActor(user));
  if (!item) notFound();
  const [talk, people] = [await getTalk(db, target, toActor(user)), await listMentionables(db)];

  return (
    <main className="narrow">
      <header className="page-head">
        <Link href="/" className="crumb">Home</Link>
        <h1>The talk</h1>
      </header>
      <Notices error={error} saved={saved} />
      <FeedCard entry={item} page={own} now={new Date()} withThreadLink={false} />
      <Talk target={target} talk={talk} withReactions={false} page={own} people={people} title="Comments" />
    </main>
  );
}
