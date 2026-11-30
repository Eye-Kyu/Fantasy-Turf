"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { attendanceSchema, gameweekActionSchema, goalVoteSchema, predictionSchema, rsvpSchema, voteSchema } from "@/lib/schemas";
import { savePrediction } from "@/server/predictions";
import { confirmAttendance, setRsvp } from "@/server/calendar";
import { requireUser, toActor } from "@/server/current-user";
import { ForbiddenError, NotFoundError, RsvpClosedError } from "@/server/errors";
import { castGoalVote, castVote } from "@/server/social";
import { markGoingAsAttended } from "@/server/gameday";
import { wantsStay } from "@/lib/forms";
import { runFormAction } from "../action-helper";

/** Sends the user back to the gameweek page with a notice or error code. */
function backTo(gameweekId: string, query: string): never {
  revalidatePath(`/gameweeks/${gameweekId}`);
  redirect(`/gameweeks/${gameweekId}?${query}`);
}

/** Saves an RSVP: your own, or (organizers) another player's. */
export async function rsvpAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const parsed = rsvpSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect("/gameweeks?error=invalid");
  const { gameweekId, status } = parsed.data;

  const playerId = parsed.data.playerId ?? user.playerId;
  if (!playerId) backTo(gameweekId, "error=invalid");

  try {
    await setRsvp(getDb(), toActor(user), { gameweekId, playerId, status });
  } catch (error) {
    if (error instanceof RsvpClosedError) backTo(gameweekId, "error=rsvp-closed");
    if (error instanceof ForbiddenError) backTo(gameweekId, "error=forbidden");
    if (error instanceof NotFoundError) redirect("/gameweeks?error=invalid");
    throw error;
  }
  // An instant button already shows the answer: refresh in place.
  if (wantsStay(formData)) {
    // The whole layout: answering lifts the match-day RSVP gate on whatever page it covered.
    revalidatePath("/", "layout");
    return;
  }
  // Answered from the home screen's next-match card: stay on the home screen.
  if (formData.get("from") === "home") {
    revalidatePath("/");
    redirect("/?saved=rsvp");
  }
  backTo(gameweekId, "saved=rsvp");
}

/** Marks a player as having turned up (or not). Organizers only. */
export async function attendanceAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const parsed = attendanceSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect("/gameweeks?error=invalid");

  try {
    await confirmAttendance(getDb(), toActor(user), parsed.data);
  } catch (error) {
    if (error instanceof ForbiddenError) backTo(parsed.data.gameweekId, "error=forbidden");
    if (error instanceof NotFoundError) redirect("/gameweeks?error=invalid");
    throw error;
  }
  revalidatePath(`/gameweeks/${parsed.data.gameweekId}`);
  revalidatePath(`/gameweeks/${parsed.data.gameweekId}/run`);
  if (wantsStay(formData)) return;
  redirect(`/gameweeks/${parsed.data.gameweekId}/run?saved=attendance#players`);
}

/** Marks everyone who said Going as here. Organizers only. */
export async function markAllHereAction(formData: FormData): Promise<void> {
  await runFormAction(formData, {
    schema: gameweekActionSchema, page: (i) => `/gameweeks/${i.gameweekId}/run#players`, notice: "all-here",
    change: (actor, i) => markGoingAsAttended(getDb(), actor, i.gameweekId),
  });
}

/** Casts or changes the signed-in user's player of the week vote. */
export async function voteAction(formData: FormData): Promise<void> {
  await runFormAction(formData, {
    schema: voteSchema, page: (i) => `/gameweeks/${i.gameweekId}#vote`, notice: "vote",
    change: (actor, i) => castVote(getDb(), actor, i),
  });
}

/** Saves the signed-in user's score prediction for a match (until kick-off). */
export async function predictAction(formData: FormData): Promise<void> {
  await runFormAction(formData, {
    schema: predictionSchema, page: (i) => i.back, notice: "prediction",
    change: (actor, i) => savePrediction(getDb(), actor, i),
  });
}

/** Casts or changes the signed-in user's goal of the week vote. */
export async function goalVoteAction(formData: FormData): Promise<void> {
  await runFormAction(formData, {
    schema: goalVoteSchema, page: (i) => `/gameweeks/${i.gameweekId}#goal-vote`, notice: "vote",
    change: (actor, i) => castGoalVote(getDb(), actor, i),
  });
}
