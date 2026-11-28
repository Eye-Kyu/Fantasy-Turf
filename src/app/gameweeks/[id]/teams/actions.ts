"use server";

import { getDb } from "@/db/client";
import { addMatchSchema, assignPlayerSchema, copyTeamsSchema, deleteMatchSchema, formatSchema, renameTeamSchema, unassignPlayerSchema } from "@/lib/schemas";
import { assignPlayer, copyTeams, createMatch, deleteMatch, renameTeam, setPlayersPerSide, unassignPlayer } from "@/server/teams";
import { runFormAction } from "../../../action-helper";

const page = (input: { gameweekId: string }) => `/gameweeks/${input.gameweekId}/teams`;

export async function addMatchAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: addMatchSchema, page, notice: "teams", change: (actor, i) => createMatch(getDb(), actor, i.gameweekId) });
}

export async function deleteMatchAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: deleteMatchSchema, page, notice: "teams", change: (actor, i) => deleteMatch(getDb(), actor, i.matchId) });
}

export async function assignPlayerAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: assignPlayerSchema, page, notice: "teams", change: (actor, i) => assignPlayer(getDb(), actor, i) });
}

export async function unassignPlayerAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: unassignPlayerSchema, page, notice: "teams", change: (actor, i) => unassignPlayer(getDb(), actor, i) });
}

export async function renameTeamAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: renameTeamSchema, page, notice: "teams", change: (actor, i) => renameTeam(getDb(), actor, i) });
}

export async function copyTeamsAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: copyTeamsSchema, page, notice: "teams", change: (actor, i) => copyTeams(getDb(), actor, i) });
}

export async function formatAction(formData: FormData): Promise<void> {
  await runFormAction(formData, { schema: formatSchema, page, notice: "format", change: (actor, i) => setPlayersPerSide(getDb(), actor, i) });
}
