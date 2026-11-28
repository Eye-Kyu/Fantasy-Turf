import { describe, expect, it } from "vitest";
import type { DbExecutor } from "@/db/client";
import { violationTypes } from "@/db/schema";
import { fileAppeal, resolveAppeal } from "./appeals";
import { ForbiddenError } from "./errors";
import { issueFine, listGameweekFines } from "./fines";
import { setupMatch as setup, uuid } from "./match-test-utils";
import { listNotifications } from "./notifications";
import { makeUser, withRollback } from "./test-utils";

async function fineA1(db: DbExecutor, s: Awaited<ReturnType<typeof setup>>) {
  const [violation] = await db.insert(violationTypes).values({ name: `V${uuid()}`, defaultPoints: 2 }).returning({ id: violationTypes.id });
  await issueFine(db, s.organizer.actor, { gameweekId: s.gameweek.id, playerId: s.a1.playerId, violationTypeId: violation!.id });
  const [fine] = await listGameweekFines(db, s.gameweek.id);
  return fine!;
}

describe("fine appeals", () => {
  it("tells the player they were fined, and lets only them appeal, once", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const fine = await fineA1(db, s);
      expect((await listNotifications(db, s.a1.actor.userId)).items[0]).toMatchObject({ kind: "fined" });

      await expect(fileAppeal(db, s.a2.actor, { fineId: fine.id, reason: "Not me" })).rejects.toMatchObject({ code: "appeal-not-yours" });
      await fileAppeal(db, s.a1.actor, { fineId: fine.id, reason: "I was on time" });
      await expect(fileAppeal(db, s.a1.actor, { fineId: fine.id, reason: "Again" })).rejects.toMatchObject({ code: "appeal-exists" });
      const [listed] = await listGameweekFines(db, s.gameweek.id);
      expect(listed).toMatchObject({ appealStatus: "OPEN", appealReason: "I was on time" });
    }));

  it("needs a different organizer to decide, and upholding voids the fine and tells the player", () =>
    withRollback(async (db) => {
      const s = await setup(db);
      const fine = await fineA1(db, s);
      const other = await makeUser(db, "Second organizer", "ORGANIZER");
      await fileAppeal(db, s.a1.actor, { fineId: fine.id, reason: "I was on time" });
      const appealId = (await listGameweekFines(db, s.gameweek.id))[0]!.appealId!;
      expect((await listNotifications(db, other.actor.userId)).items[0]).toMatchObject({ kind: "appeal" });

      await expect(resolveAppeal(db, s.organizer.actor, { appealId, upheld: true })).rejects.toMatchObject({ code: "appeal-own-fine" });
      await expect(resolveAppeal(db, s.a2.actor, { appealId, upheld: true })).rejects.toBeInstanceOf(ForbiddenError);
      await resolveAppeal(db, other.actor, { appealId, upheld: true, response: "Fair enough" });

      const [after] = await listGameweekFines(db, s.gameweek.id);
      expect(after!.voidedAt).not.toBeNull();
      expect(after).toMatchObject({ appealStatus: "UPHELD", appealResponse: "Fair enough" });
      expect((await listNotifications(db, s.a1.actor.userId)).items.map((n) => n.kind)).toContain("appeal-resolved");
      await expect(resolveAppeal(db, other.actor, { appealId, upheld: false })).rejects.toMatchObject({ code: "appeal-closed" });
    }));
});
