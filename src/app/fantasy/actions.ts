"use server";

import { getDb } from "@/db/client";
import {
  addPlayerSchema, cancelChipSchema, challengeSchema, duelResponseSchema, freeHitSwapSchema, leagueCodeSchema, leagueIdSchema, leagueNameSchema, lineupSchema,
  playChipSchema, squadIdentitySchema, squadSchema, transferSchema,
} from "@/lib/schemas";
import { challengeDuel, respondToDuel } from "@/server/duels";
import { createLeague, joinLeague, leaveLeague } from "@/server/leagues";
import { cancelChip, freeHitSwap, playChip } from "@/server/chips";
import { addPlayer, createSquad, setLineup, transferPlayer, updateSquadIdentity } from "@/server/fantasy";
import { runFormAction } from "../action-helper";

/** Lineup, kit and chip changes come back to the Pick Team tab (Points is the default while a gameweek is live). */
const page = () => "/fantasy?tab=team";
/** Transfers, fill-ups and Free Hit swaps come back to the Transfers tab. */
const transfersTab = () => "/fantasy?tab=transfers";

export async function createSquadAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: squadSchema, page, invalidPage: "/fantasy", notice: "squad-created", change: (actor, i) => createSquad(getDb(), actor, i) });
}

export async function squadIdentityAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: squadIdentitySchema, page, invalidPage: "/fantasy", notice: "squad-identity", change: (actor, i) => updateSquadIdentity(getDb(), actor, i) });
}

export async function setLineupAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: lineupSchema, page, invalidPage: "/fantasy", notice: "lineup", change: (actor, i) => setLineup(getDb(), actor, i) });
}

export async function transferAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: transferSchema, page: transfersTab, invalidPage: "/fantasy", notice: "transfer", change: (actor, i) => transferPlayer(getDb(), actor, i) });
}

export async function addPlayerAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: addPlayerSchema, page: transfersTab, invalidPage: "/fantasy", notice: "player-added", change: (actor, i) => addPlayer(getDb(), actor, i) });
}

export async function playChipAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: playChipSchema, page, invalidPage: "/fantasy", notice: "chip", change: (actor, i) => playChip(getDb(), actor, i) });
}

export async function cancelChipAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: cancelChipSchema, page, invalidPage: "/fantasy", notice: "chip-cancelled", change: (actor, i) => cancelChip(getDb(), actor, i) });
}

export async function freeHitSwapAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: freeHitSwapSchema, page: transfersTab, invalidPage: "/fantasy", notice: "free-hit-swap", change: (actor, i) => freeHitSwap(getDb(), actor, i) });
}

/** Duels and mini-leagues live on the Points tab. */
const pointsTab = (anchor: string) => () => `/fantasy?tab=points#${anchor}`;

export async function challengeAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: challengeSchema, page: (i) => i.back, invalidPage: "/fantasy", notice: "duel-sent", change: (actor, i) => challengeDuel(getDb(), actor, i) });
}

export async function respondDuelAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: duelResponseSchema, page: pointsTab("duels"), invalidPage: "/fantasy", notice: "duel-answered", change: (actor, i) => respondToDuel(getDb(), actor, i) });
}

export async function createLeagueAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: leagueNameSchema, page: pointsTab("leagues"), invalidPage: "/fantasy?tab=points", notice: "league-created", change: (actor, i) => createLeague(getDb(), actor, i) });
}

export async function joinLeagueAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: leagueCodeSchema, page: pointsTab("leagues"), invalidPage: "/fantasy?tab=points", notice: "league-joined", change: (actor, i) => joinLeague(getDb(), actor, i) });
}

export async function leaveLeagueAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: leagueIdSchema, page: pointsTab("leagues"), invalidPage: "/fantasy?tab=points", notice: "league-left", change: (actor, i) => leaveLeague(getDb(), actor, i) });
}
