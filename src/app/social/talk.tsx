import Link from "next/link";
import { MessageCircle } from "lucide-react";
import type { SocialTarget } from "@/lib/domain";
import { formatKickoff } from "@/lib/time";
import type { TalkComment, TalkView } from "@/server/talk";
import { Avatar } from "../components";
import { commentAction, reactionAction, removeCommentAction } from "./actions";
import { CommentBox, ReplyButton } from "./comment-box";
import { ReactionBar } from "./reaction-bar";

/** A comment's text with its @mentions drawn as links to the players' profiles. */
function CommentText({ comment }: { comment: TalkComment }) {
  return (
    <span className="comment-body">
      {comment.segments.map((segment, i) =>
        segment.playerId ? (
          <Link key={i} href={`/players/${segment.playerId}`} className="mention">{segment.text}</Link>
        ) : (
          <span key={i}>{segment.text}</span>
        ),
      )}
    </span>
  );
}

/**
 * Reactions and the comment thread for one social target, with the box to add to it.
 * `page` is where the forms come back to; the block is anchored at `anchor` so they land
 * right here. Pass `title` to draw it as its own card, or leave it out inside another card;
 * `withReactions={false}` when the reactions are already shown just above (a feed card).
 */
export function Talk({ target, talk, page, anchor = "talk", people, title, placeholder, withReactions = true }: {
  target: SocialTarget;
  talk: TalkView;
  page: string;
  anchor?: string;
  people: readonly { playerId: string; displayName: string }[];
  title?: string;
  placeholder?: string;
  withReactions?: boolean;
}) {
  const back = `${page}#${anchor}`;
  const body = (
    <>
      {withReactions && <ReactionBar targetType={target.type} targetId={target.id} back={back} reactions={talk.reactions} action={reactionAction} />}
      {talk.comments.length > 0 && (
        <ul className="plain comments">
          {talk.comments.map((comment) => (
            <li key={comment.id}>
              {comment.authorPlayerId && <Avatar playerId={comment.authorPlayerId} name={comment.authorName} />}
              <span className="row-main">
                <span className="meta comment-meta">
                  {comment.authorPlayerId ? <Link href={`/players/${comment.authorPlayerId}`}>{comment.authorName}</Link> : <span>{comment.authorName}</span>}
                  <time dateTime={comment.createdAt.toISOString()}>{formatKickoff(comment.createdAt)}</time>
                </span>
                <CommentText comment={comment} />
                <span className="comment-actions">
                  <ReplyButton targetType={target.type} targetId={target.id} name={comment.authorName} />
                  {comment.canRemove && (
                    <form action={removeCommentAction}>
                      <input type="hidden" name="commentId" value={comment.id} />
                      <input type="hidden" name="back" value={back} />
                      <button type="submit" className="link small-link">Remove</button>
                    </form>
                  )}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <CommentBox
        targetType={target.type}
        targetId={target.id}
        back={back}
        people={people.map((p) => ({ playerId: p.playerId, name: p.displayName }))}
        action={commentAction}
        placeholder={placeholder}
      />
    </>
  );

  if (!title) return <div className="talk" id={anchor}>{body}</div>;
  return (
    <section className="card talk" id={anchor} aria-labelledby={`${anchor}-heading`}>
      <h2 id={`${anchor}-heading`}><MessageCircle aria-hidden="true" />{title}</h2>
      {body}
    </section>
  );
}
