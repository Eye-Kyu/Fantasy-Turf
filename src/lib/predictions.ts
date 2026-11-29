/**
 * Score predictions: how a prediction scores against the real result. Pure.
 */
import { PREDICTION } from "./constants";

export interface Score {
  side1: number;
  side2: number;
}

const outcome = (s: Score) => Math.sign(s.side1 - s.side2);

/** PREDICTION.EXACT for the exact score, PREDICTION.RESULT for the right winner (or a draw), else 0. */
export function predictionPoints(prediction: Score, actual: Score): number {
  if (prediction.side1 === actual.side1 && prediction.side2 === actual.side2) return PREDICTION.EXACT;
  return outcome(prediction) === outcome(actual) ? PREDICTION.RESULT : 0;
}

/** Predictions are open until kick-off. */
export function predictionsOpen(kickoffAt: Date, now: Date): boolean {
  return now.getTime() < kickoffAt.getTime();
}
