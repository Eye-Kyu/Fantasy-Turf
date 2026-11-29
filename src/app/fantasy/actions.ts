"use server";

import { getDb } from "@/db/client";
import { addPlayerSchema, cancelChipSchema, freeHitSwapSchema, lineupSchema, playChipSchema, squadSchema, transferSchema } from "@/lib/schemas";
import { cancelChip, freeHitSwap, playChip } from "@/server/chips";
import { addPlayer, createSquad, setLineup, transferPlayer } from "@/server/fantasy";
import { runFormAction } from "../action-helper";

const page = () => "/fantasy";
/** Transfers, fill-ups and Free Hit swaps come back to the Transfers tab. */
const transfersTab = () => "/fantasy?tab=transfers";

export async function createSquadAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: squadSchema, page, invalidPage: "/fantasy", notice: "squad-created", change: (actor, i) => createSquad(getDb(), actor, i) });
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
