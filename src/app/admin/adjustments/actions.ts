"use server";

import { getDb } from "@/db/client";
import { adjustPointsSchema, voidAdjustmentSchema } from "@/lib/schemas";
import { adjustSeasonPoints, voidAdjustment } from "@/server/adjustments";
import { runFormAction } from "../../action-helper";

const page = () => "/admin/adjustments";

export async function adjustPointsAction(formData: FormData): Promise<void> {
  await runFormAction(formData, {
    schema: adjustPointsSchema, page, invalidPage: page(), notice: "adjusted",
    change: (actor, input) => adjustSeasonPoints(getDb(), actor, input),
  });
}

export async function voidAdjustmentAction(formData: FormData): Promise<void> {
  await runFormAction(formData, {
    schema: voidAdjustmentSchema, page, invalidPage: page(), notice: "adjustment-voided",
    change: (actor, input) => voidAdjustment(getDb(), actor, input.adjustmentId),
  });
}
