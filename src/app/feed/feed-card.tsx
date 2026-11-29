import Link from "next/link";
import { ArrowLeftRight, Coins, Flag, Gavel, Goal, MessageCircle, Star, TrendingUp, type LucideIcon } from "lucide-react";
import type { FeedItem, FeedKind, FeedPerson } from "@/lib/feed";
import { feedItemKey } from "@/lib/feed";
import { playerCardHref } from "@/lib/links";
import { targetHref } from "@/lib/social";
import { formatAgo } from "@/lib/time";
import type { FeedEntry } from "@/server/feed";
import { Avatar, AvatarStack } from "../components";
import { reactionAction } from "../social/actions";
import { ReactionBar } from "../social/reaction-bar";

const ICON: Record<FeedKind, LucideIcon> = {
  goal: Goal, result: Flag, fine: Gavel, transfer: ArrowLeftRight, potw: Star, prices: TrendingUp, bets: Coins,
};

function Who({ person }: { person: FeedPerson }) {
  return <Link href={playerCardHref(person.playerId)} className="feed-who" scroll={false}>{person.name}</Link>;
}

/** "A, B & C" with each name a profile link. */
function Names({ people }: { people: readonly FeedPerson[] }) {
  return (
    <>
      {people.map((p, i) => (
        <span key={p.playerId}>
          {i > 0 && (i === people.length - 1 ? " & " : ", ")}
          <Who person={p} />
        </span>
      ))}
    </>
  );
}

const money = (change: number) => `${change > 0 ? "+" : "−"}${Math.abs(change).toFixed(1)}M`;

/** The faces an item leads with: who it is about. */
function faces(item: FeedItem): FeedPerson[] {
  switch (item.kind) {
    case "goal": return [item.scorer, ...(item.assister ? [item.assister] : [])];
    case "result": return item.motm ? [item.motm] : [];
    case "fine": return [item.player];
    case "transfer": return [item.manager];
    case "potw": return item.winners;
    case "prices": return [...item.risers, ...item.fallers].slice(0, 3);
    case "bets": return item.winners;
  }
}

/** The item's one line of news. */
function Headline({ item }: { item: FeedItem }) {
  switch (item.kind) {
    case "goal":
      return <><Who person={item.scorer} /> scored{item.assister && <>, set up by <Who person={item.assister} /></>}</>;
    case "result": {
      const [home, away] = item.teams;
      return (
        <span className="feed-score">
          {home?.name} <strong>{home?.goals ?? 0}–{away?.goals ?? 0}</strong> {away?.name}
          {item.motm && <span className="feed-sub">Man of the match: <Who person={item.motm} /></span>}
        </span>
      );
    }
    case "fine":
      return <><Who person={item.player} /> was fined <span className="loss">−{item.points}</span> for {item.violation.toLowerCase()}</>;
    case "transfer":
      return <><Who person={item.manager} /> brought in <Who person={item.in} /> for <Who person={item.out} /></>;
    case "potw":
      return <><Names people={item.winners} /> {item.winners.length === 1 ? "is" : "are"} player of the week <span className="feed-sub">{item.votes} vote{item.votes === 1 ? "" : "s"}</span></>;
    case "prices":
      return (
        <span>
          Prices moved after the lock
          <span className="feed-sub">
            {[...item.risers, ...item.fallers].map((m, i) => (
              <span key={m.playerId}>{i > 0 && ", "}<Who person={m} /> <span className={m.change > 0 ? "gain" : "loss"}>{money(m.change)}</span></span>
            ))}
          </span>
        </span>
      );
    case "bets":
      return (
        <span>
          Bet winners
          <span className="feed-sub">
            {item.winners.map((w, i) => <span key={w.playerId}>{i > 0 && ", "}<Who person={w} /> <span className="gain">+{w.won}</span></span>)}
          </span>
        </span>
      );
  }
}

/** Where the item's details live (the match, the gameweek, the market). */
function detailHref(item: FeedItem): string | null {
  if (item.kind === "goal" || item.kind === "result") return `/matches/${item.matchId}`;
  if (item.kind === "potw") return `/gameweeks/${item.gameweekId}#vote`;
  if (item.kind === "prices") return "/fantasy";
  return null;
}

/**
 * One feed item: who, what, when, and what people made of it (reactions you can tap and
 * a count of comments that opens the thread). `page` is where reaction forms come back to.
 */
export function FeedCard({ entry, page, now, withThreadLink = true }: { entry: FeedEntry; page: string; now: Date; withThreadLink?: boolean }) {
  const Icon = ICON[entry.kind];
  const key = feedItemKey(entry);
  const people = faces(entry);
  const details = detailHref(entry);
  return (
    <article className={`feed-card feed-${entry.kind}`} id={`f-${key}`}>
      <div className="feed-top">
        {people.length === 1 ? <Avatar playerId={people[0]!.playerId} name={people[0]!.name} size="m" /> : people.length > 1 ? (
          <AvatarStack people={people.map((p) => ({ playerId: p.playerId, name: p.name }))} size="s" max={3} />
        ) : (
          <span className="feed-icon" aria-hidden="true"><Icon /></span>
        )}
        <div className="feed-text">
          <p className="feed-headline"><Headline item={entry} /></p>
          <p className="meta feed-meta">
            <Icon aria-hidden="true" />
            Gameweek {entry.gameweekNumber}
            {"matchNumber" in entry && <>, match {entry.matchNumber}</>}
            <span aria-hidden="true"> · </span>
            <time dateTime={entry.at.toISOString()}>{formatAgo(entry.at, now)}</time>
            {details && <> <span aria-hidden="true"> · </span><Link href={details}>Details</Link></>}
          </p>
        </div>
      </div>
      {entry.target && entry.talk && (
        <div className="feed-talk">
          <ReactionBar targetType={entry.target.type} targetId={entry.target.id} back={`${page}#f-${key}`} reactions={entry.talk.reactions} action={reactionAction} compact />
          {withThreadLink && (
            <Link href={targetHref(entry.target)} className="feed-comments">
              <MessageCircle aria-hidden="true" />
              {entry.talk.comments > 0 ? `${entry.talk.comments} comment${entry.talk.comments === 1 ? "" : "s"}` : "Comment"}
            </Link>
          )}
        </div>
      )}
    </article>
  );
}
