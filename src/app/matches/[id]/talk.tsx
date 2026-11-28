import Link from "next/link";
import { MessageCircle, Send } from "lucide-react";
import { SOCIAL } from "@/lib/constants";
import { REACTION_EMOJI } from "@/lib/social";
import { formatKickoff } from "@/lib/time";
import type { getMatchSocial } from "@/server/social";
import { Notices } from "../../components";
import { commentAction, reactionAction, removeCommentAction } from "./actions";

/**
 * Notice codes from the social actions, shown here rather than at the top of the page
 * (which the #talk anchor scrolls past). Posting a comment or a reaction needs no notice:
 * the result is right there.
 */
export const TALK_NOTICES = new Set(["comment", "comment-removed", "reaction", "comment-not-yours"]);

/**
 * The banter section under a match: a row of reactions (tap to toggle) and the comments.
 * Anchored at #talk so the social actions come back to it.
 */
export function MatchTalk({
  matchId,
  social,
  error,
  saved,
}: {
  matchId: string;
  social: Awaited<ReturnType<typeof getMatchSocial>>;
  error?: string;
  saved?: string;
}) {
  const { comments, reactions } = social;
  return (
    <section className="card talk" id="talk" aria-labelledby="talk-heading">
      <h2 id="talk-heading"><MessageCircle aria-hidden="true" />Banter</h2>
      <Notices error={error && TALK_NOTICES.has(error) ? error : undefined} saved={saved === "comment-removed" ? saved : undefined} />

      <div className="reactions" role="group" aria-label="Reactions">
        {reactions.map(({ reaction, count, mine }) => (
          <form key={reaction} action={reactionAction}>
            <input type="hidden" name="matchId" value={matchId} />
            <input type="hidden" name="reaction" value={reaction} />
            <button
              type="submit"
              className={`reaction${mine ? " mine" : ""}`}
              aria-pressed={mine}
              aria-label={`${REACTION_EMOJI[reaction].label}, ${count}`}
            >
              <span aria-hidden="true">{REACTION_EMOJI[reaction].emoji}</span>
              {count > 0 && <span className="reaction-count">{count}</span>}
            </button>
          </form>
        ))}
      </div>

      {comments.length === 0 ? (
        <p className="muted">No comments yet. Start the banter.</p>
      ) : (
        <ul className="plain comments">
          {comments.map((comment) => (
            <li key={comment.id}>
              <span className="row-main">
                <span className="meta comment-meta">
                  {comment.authorPlayerId ? <Link href={`/players/${comment.authorPlayerId}`}>{comment.authorName}</Link> : <span>{comment.authorName}</span>}
                  <time dateTime={comment.createdAt.toISOString()}>{formatKickoff(comment.createdAt)}</time>
                </span>
                <span className="comment-body">{comment.body}</span>
              </span>
              {comment.canRemove && (
                <form action={removeCommentAction}>
                  <input type="hidden" name="matchId" value={matchId} />
                  <input type="hidden" name="commentId" value={comment.id} />
                  <button type="submit" className="small ghost">Remove</button>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}

      <form action={commentAction} className="stack">
        <input type="hidden" name="matchId" value={matchId} />
        <label>Add a comment
          <textarea name="body" required maxLength={SOCIAL.COMMENT_MAX_LENGTH} rows={2} placeholder="Who was the real man of the match?" />
        </label>
        <button type="submit"><Send aria-hidden="true" />Post</button>
      </form>
    </section>
  );
}
