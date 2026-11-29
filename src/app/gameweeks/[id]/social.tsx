import { Goal, Megaphone, Star, Trophy } from "lucide-react";
import { recapHighlights, type GameweekRecap, gameweekRecapText, whatsappShareUrl } from "@/lib/share";
import { formatKickoff } from "@/lib/time";
import type { GoalVoteView, VoteView } from "@/server/social";
import { shirtName } from "@/lib/names";
import { Notices } from "../../components";
import { goalVoteAction, voteAction } from "../actions";
import { FacePicker } from "../../instant";
import { CopyButton } from "./teams/copy-button";

/** Notice codes from the vote form, shown in the vote card (the #vote anchor scrolls past the top). */
export const VOTE_NOTICES = new Set(["vote", "vote-closed", "vote-self", "vote-not-played", "vote-own-goal", "vote-not-a-goal"]);

/**
 * The player of the week vote: pick anyone who played except yourself, until the window
 * closes. The running count is hidden while voting is open so late voters aren't swayed.
 */
export function PlayerOfWeekVote({
  gameweekId,
  vote,
  ownPlayerId,
  error,
  saved,
}: {
  gameweekId: string;
  vote: VoteView;
  ownPlayerId: string | null;
  error?: string;
  saved?: string;
}) {
  const choices = vote.candidates.filter((c) => c.playerId !== ownPlayerId);
  return (
    <section className="card" id="vote" aria-labelledby="vote-heading">
      <h2 id="vote-heading"><Star aria-hidden="true" />Player of the week</h2>
      <Notices error={error && VOTE_NOTICES.has(error) ? error : undefined} saved={saved === "vote" ? saved : undefined} />
      {vote.phase === "closed" ? (
        vote.winners ? (
          <p className="vote-winner">
            <span className="vote-crown" aria-hidden="true"><Trophy /></span>
            <strong>{vote.winners.names.join(" & ")}</strong>
            <span className="muted">{vote.winners.votes} of {vote.totalVotes} votes</span>
          </p>
        ) : (
          <p className="muted">Nobody voted this week.</p>
        )
      ) : choices.length === 0 ? (
        <p className="muted">Voting is open until {formatKickoff(vote.closesAt)}. Players appear here once they are marked as attended.</p>
      ) : (
        <>
          <p className="muted">
            Who was the best on the pitch? Voting closes {formatKickoff(vote.closesAt)}; the winner is revealed then.
            {vote.totalVotes > 0 && ` ${vote.totalVotes} vote${vote.totalVotes === 1 ? "" : "s"} so far.`}
          </p>
          <FacePicker
            label="Your pick for player of the week"
            people={choices.map((c) => ({ id: c.playerId, playerId: c.playerId, name: c.displayName }))}
            mine={vote.myVote}
            action={voteAction}
            fields={{ gameweekId }}
          />
        </>
      )}
    </section>
  );
}

/** The gameweek in review with ways to share it: copy the text, open WhatsApp, or open the picture. */
export function GameweekRecapCard({ gameweekId, recap, url }: { gameweekId: string; recap: GameweekRecap; url?: string }) {
  const highlights = recapHighlights(recap);
  const text = gameweekRecapText(recap, url);
  return (
    <section className="card" aria-labelledby="recap-heading">
      <h2 id="recap-heading"><Megaphone aria-hidden="true" />Gameweek in review{recap.final ? "" : " (so far)"}</h2>
      {highlights.length === 0 ? (
        <p className="muted">Nothing recorded yet. Highlights appear as goals and points come in.</p>
      ) : (
        <dl className="recap">
          {highlights.map((h) => (
            <div key={h.label}><dt>{h.label}</dt><dd>{h.text}</dd></div>
          ))}
        </dl>
      )}
      <details>
        <summary>Show the message</summary>
        <textarea readOnly rows={Math.min(14, text.split("\n").length + 1)} value={text} aria-label="Recap message" />
      </details>
      <div className="row-actions">
        <CopyButton text={text} />
        <a href={whatsappShareUrl(text)} target="_blank" rel="noopener noreferrer" className="button ghost">Share on WhatsApp</a>
        <a href={`/api/gameweeks/${gameweekId}/card`} target="_blank" rel="noopener noreferrer" className="button ghost">Recap card (image)</a>
      </div>
    </section>
  );
}

/** "Kariuki, match 1, from Gaucho": a goal as the vote names it. */
const goalDetail = (g: GoalVoteView["goals"][number]) => `Match ${g.matchNumber}${g.assister ? `, from ${shirtName(g.assister.name)}` : ""}`;

/**
 * Goal of the week: tap the best goal of the gameweek (not your own), in the same window as
 * player of the week; the winner is revealed when it closes.
 */
export function GoalOfWeekVote({ gameweekId, vote, ownUserId }: { gameweekId: string; vote: GoalVoteView; ownUserId: string }) {
  if (vote.phase === "before" || (vote.goals.length === 0 && vote.phase === "open")) return null;
  const choices = vote.goals.filter((g) => g.scorer.userId !== ownUserId);
  return (
    <section className="card" id="goal-vote" aria-labelledby="goal-vote-heading">
      <h2 id="goal-vote-heading"><Goal aria-hidden="true" />Goal of the week</h2>
      {vote.phase === "closed" ? (
        vote.winners ? (
          <p className="vote-winner">
            <span className="vote-crown" aria-hidden="true"><Trophy /></span>
            <strong>{vote.winners.goals.map((g) => `${g.scorer.name} (${goalDetail(g)})`).join(" & ")}</strong>
            <span className="muted">{vote.winners.votes} of {vote.totalVotes} votes</span>
          </p>
        ) : (
          <p className="muted">No goal got a vote this week.</p>
        )
      ) : (
        <>
          <p className="muted">Which goal was the best? Voting closes {formatKickoff(vote.closesAt)}.</p>
          {choices.length === 0 ? (
            <p className="muted">The only goals so far are yours. Modest of you.</p>
          ) : (
            <FacePicker
              label="Your pick for goal of the week"
              people={choices.map((g) => ({ id: g.eventId, playerId: g.scorer.playerId, name: shirtName(g.scorer.name), detail: goalDetail(g) }))}
              mine={vote.myVote}
              action={goalVoteAction}
              fields={{ gameweekId }}
              name="eventId"
            />
          )}
        </>
      )}
    </section>
  );
}
