"use server";

import { getDb } from "@/db/client";
import {
  addMissedEventSchema, changeEventPlayerSchema, eventActionSchema, gameweekActionSchema, matchActionSchema, motmSchema, propsSchema,
} from "@/lib/schemas";
import {
  addMissedEvent, changeEventPlayer, claimScoring, lockGameweek, reconcileMatch, releaseScoring, setManOfTheMatch, voidEvent,
} from "@/server/scoring";
import { giveProps } from "@/server/props";
import { runFormAction } from "../../action-helper";

const page = (input: { matchId?: string }) => `/matches/${input.matchId}`;
/** Reviewing a match (organizers) happens on its own screen; those forms come back there. */
const review = (input: { matchId?: string }) => `/matches/${input.matchId}/review`;
const lockSchema = gameweekActionSchema.required({ matchId: true });

export async function claimScoringAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: matchActionSchema, page, notice: "scoring", change: (actor, i) => claimScoring(getDb(), actor, i.matchId) });
}

export async function releaseScoringAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: matchActionSchema, page, notice: "released", change: (actor, i) => releaseScoring(getDb(), actor, i.matchId) });
}

export async function voidEventAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: eventActionSchema, page: review, notice: "event", change: (actor, i) => voidEvent(getDb(), actor, i) });
}

export async function changePlayerAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: changeEventPlayerSchema, page: review, notice: "event", change: (actor, i) => changeEventPlayer(getDb(), actor, i) });
}

export async function addMissedEventAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: addMissedEventSchema, page: review, notice: "event-added", change: (actor, i) => addMissedEvent(getDb(), actor, i) });
}

export async function reconcileAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: matchActionSchema, page: review, notice: "reconciled", change: (actor, i) => reconcileMatch(getDb(), actor, i.matchId) });
}

export async function lockGameweekAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: lockSchema, page: review, notice: "gameweek-locked", change: (actor, i) => lockGameweek(getDb(), actor, i.gameweekId) });
}

export async function motmAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: motmSchema, page: review, notice: "motm", change: (actor, i) => setManOfTheMatch(getDb(), actor, i.matchId, i.playerId) });
}

/** Gives (or changes) the signed-in player's props to a teammate in this match. */
export async function propsAction(formData: FormData): Promise<void> {
  await runFormAction(formData, {
    schema: propsSchema, page: (i) => `/matches/${i.matchId}#props`, notice: "props",
    change: (actor, i) => giveProps(getDb(), actor, i),
  });
}
