import { redirect } from "next/navigation";
import { targetHref } from "@/lib/social";
import { Sheet } from "../../../../sheet";
import { parseTalkParams, TalkThread } from "../../../../talk/[type]/[id]/thread";

/** A feed item's thread opened from the feed: a sheet over the page instead of a new page. */
export default async function TalkSheet({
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
    <Sheet title="The talk">
      <TalkThread target={target} error={error} saved={saved} />
    </Sheet>
  );
}
