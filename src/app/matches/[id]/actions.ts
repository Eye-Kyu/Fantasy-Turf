"use server";

import { getDb } from "@/db/client";
import {
  addMissedEventSchema, changeEventPlayerSchema, commentSchema, eventActionSchema, gameweekActionSchema, matchActionSchema, motmSchema, reactionSchema, removeCommentSchema,
} from "@/lib/schemas";
import {
  addMissedEvent, changeEventPlayer, claimScoring, lockGameweek, reconcileMatch, releaseScoring, setManOfTheMatch, voidEvent,
} from "@/server/scoring";
import { addComment, removeComment, toggleReaction } from "@/server/social";
import { runFormAction } from "../../action-helper";

const page = (input: { matchId?: string }) => `/matches/${input.matchId}`;
// Social actions come back to the comments, not the top of the page.
const talk = (input: { matchId?: string }) => `/matches/${input.matchId}#talk`;
const lockSchema = gameweekActionSchema.required({ matchId: true });

export async function claimScoringAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: matchActionSchema, page, notice: "scoring", change: (actor, i) => claimScoring(getDb(), actor, i.matchId) });
}

export async function releaseScoringAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: matchActionSchema, page, notice: "released", change: (actor, i) => releaseScoring(getDb(), actor, i.matchId) });
}

export async function voidEventAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: eventActionSchema, page, notice: "event", change: (actor, i) => voidEvent(getDb(), actor, i) });
}

export async function changePlayerAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: changeEventPlayerSchema, page, notice: "event", change: (actor, i) => changeEventPlayer(getDb(), actor, i) });
}

export async function addMissedEventAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: addMissedEventSchema, page, notice: "event-added", change: (actor, i) => addMissedEvent(getDb(), actor, i) });
}

export async function reconcileAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: matchActionSchema, page, notice: "reconciled", change: (actor, i) => reconcileMatch(getDb(), actor, i.matchId) });
}

export async function lockGameweekAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: lockSchema, page, notice: "gameweek-locked", change: (actor, i) => lockGameweek(getDb(), actor, i.gameweekId) });
}

export async function motmAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: motmSchema, page, notice: "motm", change: (actor, i) => setManOfTheMatch(getDb(), actor, i.matchId, i.playerId) });
}

export async function commentAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: commentSchema, page: talk, notice: "comment", change: (actor, i) => addComment(getDb(), actor, i) });
}

export async function removeCommentAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: removeCommentSchema, page: talk, notice: "comment-removed", change: (actor, i) => removeComment(getDb(), actor, i.commentId) });
}

export async function reactionAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: reactionSchema, page: talk, notice: "reaction", change: (actor, i) => toggleReaction(getDb(), actor, i) });
}
