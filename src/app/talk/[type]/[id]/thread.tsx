import { notFound } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { SOCIAL_TARGETS, type SocialTarget } from "@/lib/domain";
import { targetHref } from "@/lib/social";
import { requireUser, toActor } from "@/server/current-user";
import { getFeedItem } from "@/server/feed";
import { getTalk, listMentionables } from "@/server/talk";
import { Notices } from "../../../components";
import { FeedCard } from "../../../feed/feed-card";
import { Talk } from "../../../social/talk";

const paramsSchema = z.object({ type: z.enum(SOCIAL_TARGETS.map((t) => t.toLowerCase()) as [string, ...string[]]), id: z.uuid() });

/** The social target named by a `/talk/[type]/[id]` URL, or a 404. */
export function parseTalkParams(params: { type: string; id: string }): SocialTarget {
  const parsed = paramsSchema.safeParse(params);
  if (!parsed.success) notFound();
  return { type: parsed.data.type.toUpperCase() as SocialTarget["type"], id: parsed.data.id };
}

/**
 * One feed item and its conversation: the item, its reactions and its comments with the
 * box to add one. Drawn as a full page or inside a sheet over the feed.
 */
export async function TalkThread({ target, error, saved }: { target: SocialTarget; error?: string; saved?: string }) {
  const user = await requireUser();
  const db = getDb();
  const viewer = toActor(user);
  const item = await getFeedItem(db, target, viewer);
  if (!item) notFound();
  const talk = await getTalk(db, target, viewer);
  const people = await listMentionables(db);
  const own = targetHref(target);
  return (
    <>
      <Notices error={error} saved={saved} />
      <FeedCard entry={item} page={own} now={new Date()} withThreadLink={false} />
      <Talk target={target} talk={talk} withReactions={false} page={own} people={people} placeholder="Add to the talk…" />
    </>
  );
}
