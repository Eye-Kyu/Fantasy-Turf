import Link from "next/link";
import { ArrowLeftRight, Award, Camera, Coins, Swords, Flag, Gavel, Goal, MessageCircle, Star, TrendingUp, Trophy, type LucideIcon } from "lucide-react";
import { ACHIEVEMENT_INFO } from "@/lib/achievements";
import { PHOTOS } from "@/lib/constants";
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
  goal: Goal, result: Flag, fine: Gavel, transfer: ArrowLeftRight, potw: Star, gotw: Trophy, prices: TrendingUp, bets: Coins, achievement: Award, duel: Swords, photo: Camera,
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
    case "gotw": return item.goals.map((g) => g.scorer);
    case "prices": return [...item.risers, ...item.fallers].slice(0, 3);
    case "bets": return item.winners;
    case "achievement": return [item.player];
    case "duel": return [item.challenger, item.opponent];
    case "photo": return item.uploader.playerId ? [item.uploader] : [];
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
          {item.calledIt.length > 0 && <span className="feed-sub">Called it: <Names people={item.calledIt} /></span>}
        </span>
      );
    }
    case "fine":
      return <><Who person={item.player} /> was fined <span className="loss">−{item.points}</span> for {item.violation.toLowerCase()}</>;
    case "transfer":
      return <><Who person={item.manager} /> brought in <Who person={item.in} /> for <Who person={item.out} /></>;
    case "potw":
      return <><Names people={item.winners} /> {item.winners.length === 1 ? "is" : "are"} player of the week <span className="feed-sub">{item.votes} vote{item.votes === 1 ? "" : "s"}</span></>;
    case "gotw":
      return (
        <>
          Goal of the week: <Names people={item.goals.map((g) => g.scorer)} />
          <span className="feed-sub">
            {item.goals.map((g, i) => <span key={g.matchId + i}>{i > 0 && "; "}Match {g.matchNumber}{g.assister && <>, set up by <Who person={g.assister} /></>}</span>)}
            {" · "}{item.votes} vote{item.votes === 1 ? "" : "s"}
          </span>
        </>
      );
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
    case "achievement": {
      const info = ACHIEVEMENT_INFO[item.achievement];
      return <><Who person={item.player} /> earned a badge: <span aria-hidden="true">{info.emoji}</span> <strong>{info.label}</strong><span className="feed-sub">{info.description}</span></>;
    }
    case "photo":
      return (
        <>
          {item.uploader.playerId ? <Who person={item.uploader} /> : item.uploader.name} added a photo
          {item.tagged.length > 0 && <span className="feed-sub">With <Names people={item.tagged} /></span>}
        </>
      );
    case "duel": {
      const [winner, loser] = item.challenger.points >= item.opponent.points ? [item.challenger, item.opponent] : [item.opponent, item.challenger];
      return winner.points === loser.points
        ? <>Duel drawn: <Who person={item.challenger} /> and <Who person={item.opponent} /> both scored {winner.points}</>
        : <><Who person={winner} /> beat <Who person={loser} /> in their duel <span className="feed-score"><strong>{winner.points}–{loser.points}</strong></span></>;
    }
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

/**
 * Where a tap anywhere on the card leads: the talk for a goal, fine or transfer (or the
 * match, when the talk is already open), the match for a result, the vote, the market.
 * Null when there is nowhere further to go (a fine or transfer whose talk is open).
 */
function openHref(item: FeedItem, inThread: boolean): string | null {
  switch (item.kind) {
    case "goal": return inThread ? `/matches/${item.matchId}` : targetHref(item.target!);
    case "result": return `/matches/${item.matchId}`;
    case "fine":
    case "transfer": return inThread ? null : targetHref(item.target!);
    case "potw": return `/gameweeks/${item.gameweekId}#vote`;
    case "gotw": return inThread ? `/gameweeks/${item.gameweekId}#goal-vote` : targetHref(item.target!);
    case "prices": return "/fantasy?tab=transfers";
    case "bets": return "/bets";
    case "duel": return "/fantasy?tab=points#duels";
    case "photo": return inThread ? `/api/photos/${item.target!.id}` : targetHref(item.target!);
    case "achievement": return inThread ? `/players/${item.player.playerId}` : targetHref(item.target!);
  }
}

/** What the card's tap target says to a screen reader. */
const OPEN_LABEL: Record<FeedKind, string> = {
  goal: "Open the goal", result: "Open the match", fine: "Open the fine", transfer: "Open the transfer",
  potw: "Open the vote", achievement: "Open the badge", duel: "Open your duels", photo: "Open the photo", gotw: "Open the goal", prices: "Open the market", bets: "Open bets",
};

/**
 * One feed item: who, what, when, and what people made of it (reactions you can tap and
 * a count of comments that opens the thread). `page` is where reaction forms come back to.
 */
export function FeedCard({ entry, page, now, withThreadLink = true }: { entry: FeedEntry; page: string; now: Date; withThreadLink?: boolean }) {
  const Icon = ICON[entry.kind];
  const key = feedItemKey(entry);
  const people = faces(entry);
  const open = openHref(entry, !withThreadLink);
  return (
    <article className={`feed-card feed-${entry.kind}`} id={`f-${key}`}>
      {open && <Link href={open} className="feed-open" aria-label={OPEN_LABEL[entry.kind]} scroll={false} />}
      <div className="feed-top">
        {people.length === 1 ? (
          <Link href={playerCardHref(people[0]!.playerId)} scroll={false} aria-label={people[0]!.name}><Avatar playerId={people[0]!.playerId} name={people[0]!.name} size="m" /></Link>
        ) : people.length > 1 ? (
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
          </p>
        </div>
      </div>
      {entry.kind === "photo" && (
        <figure className="feed-picture">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/photos/${entry.target!.id}${withThreadLink ? "?size=thumb" : ""}`} alt={entry.caption ?? "A game-day photo"} width={withThreadLink ? PHOTOS.THUMB_SIZE : entry.width} height={withThreadLink ? PHOTOS.THUMB_SIZE : entry.height} loading="lazy" decoding="async" />
          {entry.caption && <figcaption>{entry.caption}</figcaption>}
        </figure>
      )}
      {entry.target && entry.talk && (
        <div className="feed-talk">
          <ReactionBar targetType={entry.target.type} targetId={entry.target.id} back={`${page}#f-${key}`} reactions={entry.talk.reactions} action={reactionAction} compact />
          {withThreadLink && (
            <Link href={targetHref(entry.target)} className="feed-comments" scroll={false}>
              <MessageCircle aria-hidden="true" />
              {entry.talk.comments > 0 ? `${entry.talk.comments} comment${entry.talk.comments === 1 ? "" : "s"}` : "Comment"}
            </Link>
          )}
        </div>
      )}
    </article>
  );
}
