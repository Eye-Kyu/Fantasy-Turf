"use server";

import { getDb } from "@/db/client";
import { commentSchema, reactionSchema, removeCommentSchema } from "@/lib/schemas";
import { addComment, removeComment, toggleReaction } from "@/server/talk";
import { runFormAction } from "../action-helper";

// Talk forms say where they came from (`back`, a path on this site checked by the schema),
// since the same comments and reactions appear on match, gameweek, photo and feed pages.
const back = (input: { back: string }) => input.back;

export async function commentAction(formData: FormData): Promise<void> {
  await runFormAction(formData, {
    schema: commentSchema, page: back, notice: "comment",
    change: (actor, i) => addComment(getDb(), actor, { target: { type: i.targetType, id: i.targetId }, body: i.body }),
  });
}

export async function removeCommentAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: removeCommentSchema, page: back, notice: "comment-removed", change: (actor, i) => removeComment(getDb(), actor, i.commentId) });
}

export async function reactionAction(formData: FormData): Promise<void> {
  await runFormAction(formData, {
    schema: reactionSchema, page: back, notice: "reaction",
    change: (actor, i) => toggleReaction(getDb(), actor, { target: { type: i.targetType, id: i.targetId }, reaction: i.reaction }),
  });
}
