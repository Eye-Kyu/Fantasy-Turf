/**
 * Fine appeals. A fined player may contest a fine once, with a reason; an organizer who
 * did not issue it decides. Upholding voids the fine (points come back, ratings and bets
 * resettle if the gameweek is locked); rejecting leaves it standing. Both sides hear the
 * outcome in their notifications.
 */
import { and, eq, inArray, ne } from "drizzle-orm";
import type { DbExecutor } from "@/db/client";
import { fineAppeals, fines, players, users } from "@/db/schema";
import { type Actor, assertCan } from "./actor";
import { AppealError, NotFoundError } from "./errors";
import { voidFine } from "./fines";
import { notify } from "./notifications";

/** Files an appeal against one of the actor's own fines. */
export async function fileAppeal(db: DbExecutor, actor: Actor, input: { fineId: string; reason: string }): Promise<void> {
  const [fine] = await db
    .select({ id: fines.id, gameweekId: fines.gameweekId, voidedAt: fines.voidedAt, issuedById: fines.issuedById, ownerUserId: players.userId, playerName: players.displayName })
    .from(fines)
    .innerJoin(players, eq(players.id, fines.playerId))
    .where(eq(fines.id, input.fineId));
  if (!fine) throw new NotFoundError("Fine");
  if (fine.ownerUserId !== actor.userId) throw new AppealError("appeal-not-yours", "You can only appeal your own fines");
  if (fine.voidedAt) throw new AppealError("appeal-closed", "That fine is already voided");

  // One appeal per fine (unique on fine_id); skipping the conflict keeps a caller's transaction usable.
  const inserted = await db
    .insert(fineAppeals)
    .values({ fineId: fine.id, userId: actor.userId, reason: input.reason })
    .onConflictDoNothing({ target: fineAppeals.fineId })
    .returning({ id: fineAppeals.id });
  if (inserted.length === 0) throw new AppealError("appeal-exists", "That fine has already been appealed");
  // Every organizer except the one who issued it can decide, so they all hear about it.
  const deciders = await db
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(users.role, ["ORGANIZER", "SUPER_ADMIN"]), ne(users.id, fine.issuedById)));
  await notify(db, deciders.map((d) => d.id), {
    kind: "appeal", text: `${fine.playerName} appealed a fine`, href: `/gameweeks/${fine.gameweekId}/fines`,
  });
}

/**
 * Decides an open appeal. Organizers only, and never the organizer who issued the fine.
 * Upholding voids the fine.
 */
export async function resolveAppeal(
  db: DbExecutor,
  actor: Actor,
  input: { appealId: string; upheld: boolean; response?: string },
  now = new Date(),
): Promise<void> {
  assertCan(actor, "issueFines");
  const [appeal] = await db
    .select({ id: fineAppeals.id, status: fineAppeals.status, userId: fineAppeals.userId, fineId: fines.id, gameweekId: fines.gameweekId, issuedById: fines.issuedById })
    .from(fineAppeals)
    .innerJoin(fines, eq(fines.id, fineAppeals.fineId))
    .where(eq(fineAppeals.id, input.appealId));
  if (!appeal) throw new NotFoundError("Appeal");
  if (appeal.status !== "OPEN") throw new AppealError("appeal-closed", "That appeal is already decided");
  if (appeal.issuedById === actor.userId) throw new AppealError("appeal-own-fine", "Another organizer must decide on a fine you issued");

  await db.transaction(async (tx) => {
    await tx
      .update(fineAppeals)
      .set({ status: input.upheld ? "UPHELD" : "REJECTED", resolvedById: actor.userId, resolvedAt: now, response: input.response ?? null })
      .where(eq(fineAppeals.id, appeal.id));
    if (input.upheld) await voidFine(tx, actor, appeal.fineId, now);
    await notify(tx, [appeal.userId], {
      kind: "appeal-resolved",
      text: input.upheld ? "Your appeal was upheld: the fine is voided" : "Your appeal was turned down: the fine stands",
      href: `/gameweeks/${appeal.gameweekId}/fines`,
    });
  });
}
