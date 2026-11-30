/**
 * Input validation shared by forms (client) and server actions, so a rule is written
 * once. Field limits are generous; they exist to stop abuse, not to police names.
 */
import { SHIRT_NAME_MAX } from "./names";
import { z } from "zod";
import { normalizePhone } from "./phone";
import { KIT_COLOURS, MAX_ADJUSTMENT_POINTS, MAX_FINE_POINTS, PLAYERS_PER_SIDE, PREDICTION, SOCIAL, SQUAD, SQUAD_NAME } from "./constants";
import { CHIPS, EVENT_TYPES, KIT_PATTERNS, PROP_TAGS, REACTIONS, RSVP_CHOICES, SOCIAL_TARGETS } from "./domain";
import { parseNairobiDateTime } from "./time";

const email = z.string().trim().toLowerCase().pipe(z.email());
const displayName = z.string().trim().min(2).max(40);
// Stored in +E.164 form so every way of writing a number matches the same account.
const phone = z
  .string()
  .transform((value, ctx) => {
    const normalized = normalizePhone(value);
    if (!normalized) ctx.addIssue({ code: "custom", message: "Enter a valid phone number" });
    return normalized ?? z.NEVER;
  });

export const registerSchema = z.object({
  displayName,
  email,
  phone,
  password: z.string().min(8, "Use at least 8 characters").max(200),
  inviteToken: z.string().min(1).max(200),
});

export const loginSchema = z.object({
  // An email or a phone number; parsed by the sign-in service.
  identifier: z.string().trim().min(1).max(200),
  password: z.string().min(1),
});

export const profileSchema = z.object({
  displayName,
  // An empty bio is stored as null.
  bio: z
    .string()
    .trim()
    .max(300)
    .transform((value) => (value === "" ? null : value)),
  // The name on your shirt on the pitch; empty means "work it out from my name".
  shortName: z
    .string()
    .trim()
    .max(SHIRT_NAME_MAX)
    .optional()
    .transform((value) => (value ? value : null)),
});

export const traitSchema = z.object({
  name: z.string().trim().min(2).max(30),
  category: z.string().trim().min(2).max(30),
});

export const seasonSchema = z.object({
  name: z.string().trim().min(2).max(40),
  startsOn: z.iso.date(),
});

export const gameweekSchema = z.object({
  seasonId: z.uuid(),
  // A datetime-local form value, read as Nairobi time.
  kickoffAt: z.string().transform((value, ctx) => {
    const date = parseNairobiDateTime(value);
    if (!date) ctx.addIssue({ code: "custom", message: "Enter a valid kick-off time" });
    return date ?? z.NEVER;
  }),
});

export const rsvpSchema = z.object({
  gameweekId: z.uuid(),
  // Omitted when players answer for themselves; set by an organizer answering for someone.
  playerId: z.uuid().optional(),
  status: z.enum(RSVP_CHOICES),
});

export const attendanceSchema = z.object({
  gameweekId: z.uuid(),
  playerId: z.uuid(),
  attended: z.enum(["true", "false"]).transform((value) => value === "true"),
});

// Team-sorting forms. `gameweekId` is only where to return to after the action.
export const addMatchSchema = z.object({ gameweekId: z.uuid() });
export const deleteMatchSchema = z.object({ gameweekId: z.uuid(), matchId: z.uuid() });
export const assignPlayerSchema = z.object({ gameweekId: z.uuid(), teamId: z.uuid(), playerId: z.uuid() });
export const unassignPlayerSchema = z.object({ gameweekId: z.uuid(), matchId: z.uuid(), playerId: z.uuid() });
export const renameTeamSchema = z.object({ gameweekId: z.uuid(), teamId: z.uuid(), name: z.string().trim().min(1).max(24) });
export const copyTeamsSchema = z.object({ gameweekId: z.uuid(), fromMatchId: z.uuid(), toMatchId: z.uuid() });
export const formatSchema = z.object({
  gameweekId: z.uuid(),
  playersPerSide: z.coerce.number().int().min(PLAYERS_PER_SIDE.MIN).max(PLAYERS_PER_SIDE.MAX),
});

/** A phone's queued scoring operations (events and fines). Team ids from the phone are display-only; the server uses its own. */
export const scoringOpsSchema = z.object({
  ops: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({
          kind: z.literal("add"),
          clientId: z.uuid(),
          type: z.enum(EVENT_TYPES),
          teamId: z.uuid(),
          playerId: z.uuid(),
          relatedClientId: z.uuid().nullable(),
          occurredAt: z.iso.datetime(),
        }),
        z.object({ kind: z.literal("void"), clientId: z.uuid() }),
        // The phone's name and points are display only: the server uses the catalog's.
        z.object({
          kind: z.literal("fine"),
          clientId: z.uuid(),
          playerId: z.uuid(),
          violationTypeId: z.uuid(),
          violation: z.string().max(100),
          points: z.number().int().min(0).max(MAX_FINE_POINTS),
          occurredAt: z.iso.datetime(),
        }),
        z.object({ kind: z.literal("unfine"), clientId: z.uuid() }),
      ]),
    )
    .max(200),
});

export const matchActionSchema = z.object({ matchId: z.uuid() });
export const gameweekActionSchema = z.object({ gameweekId: z.uuid(), matchId: z.uuid().optional() });
export const eventActionSchema = z.object({ matchId: z.uuid(), clientId: z.uuid() });
export const changeEventPlayerSchema = eventActionSchema.extend({ playerId: z.uuid() });

// Forms send "" for an empty optional field; treat that as "not given".
const blankToUndefined = (value: unknown) => (value === "" ? undefined : value);
const finePoints = z.coerce.number().int().min(1).max(MAX_FINE_POINTS);

/**
 * An event the live scorer missed, added by an organizer at reconciliation. An assist names
 * its goal (and takes that goal's time); anything else may give a Nairobi clock time.
 */
export const addMissedEventSchema = z.object({
  matchId: z.uuid(),
  type: z.enum(EVENT_TYPES),
  playerId: z.uuid(),
  goalClientId: z.preprocess(blankToUndefined, z.uuid().optional()),
  time: z.preprocess(blankToUndefined, z.string().regex(/^\d{2}:\d{2}$/).optional()),
});

export const appealSchema = z.object({ gameweekId: z.uuid(), fineId: z.uuid(), reason: z.string().trim().min(3).max(280) });
export const resolveAppealSchema = z.object({
  gameweekId: z.uuid(),
  appealId: z.uuid(),
  upheld: z.enum(["true", "false"]).transform((value) => value === "true"),
  response: z.preprocess(blankToUndefined, z.string().trim().max(200).optional()),
});

export const issueFineSchema = z.object({
  gameweekId: z.uuid(),
  playerId: z.uuid(),
  violationTypeId: z.uuid(),
  points: z.preprocess(blankToUndefined, finePoints.optional()),
  matchId: z.preprocess(blankToUndefined, z.uuid().optional()),
  note: z.preprocess(blankToUndefined, z.string().trim().max(200).optional()),
});

export const voidFineSchema = z.object({ gameweekId: z.uuid(), fineId: z.uuid() });

export const violationSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.preprocess(blankToUndefined, z.string().trim().max(200).optional()),
  defaultPoints: finePoints,
});

export const updateViolationSchema = z.object({
  violationTypeId: z.uuid(),
  defaultPoints: finePoints,
  // An unchecked checkbox is simply absent from the form.
  isActive: z.preprocess((value) => value === "on", z.boolean()),
});

const asArray = (value: unknown) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);

// --- Season point adjustments ---

export const adjustPointsSchema = z.object({
  seasonId: z.uuid(),
  playerIds: z.preprocess(asArray, z.array(z.uuid()).min(1)),
  points: z.coerce.number().int().min(-MAX_ADJUSTMENT_POINTS).max(MAX_ADJUSTMENT_POINTS).refine((n) => n !== 0),
  reason: z.string().trim().min(2).max(120),
});

export const voidAdjustmentSchema = z.object({ adjustmentId: z.uuid() });

// --- Fantasy ---

const squadName = z.string().trim().min(SQUAD_NAME.MIN, `Name your squad (at least ${SQUAD_NAME.MIN} letters)`).max(SQUAD_NAME.MAX);
const kitColour = z.enum(KIT_COLOURS);

export const squadSchema = z.object({
  seasonId: z.uuid(),
  name: squadName,
  playerIds: z.preprocess(asArray, z.array(z.uuid()).length(SQUAD.SIZE)),
});

/**
 * The lineup form has one `slot_<playerId>` field per lineup player ("starter", or
 * "bench1", "bench2", ... for the bench order) and a captain; it becomes starter ids plus
 * the bench in order. How many may start is checked by setLineup against the format.
 */
export const lineupSchema = z
  .object({ gameweekId: z.uuid(), captainId: z.uuid() })
  .catchall(z.string())
  .transform((form, ctx) => {
    const starterIds: string[] = [];
    const bench: (string | undefined)[] = [];
    for (const [key, value] of Object.entries(form)) {
      if (!key.startsWith("slot_")) continue;
      const playerId = key.slice("slot_".length);
      if (!z.uuid().safeParse(playerId).success) continue;
      const order = /^bench([1-9])$/.exec(value)?.[1];
      if (value === "starter") starterIds.push(playerId);
      else if (order && !bench[Number(order) - 1]) bench[Number(order) - 1] = playerId;
      else ctx.addIssue({ code: "custom", message: "Unknown or repeated slot" });
    }
    // Sub 1, Sub 2, ... each used once with no gaps.
    const benchIds = [...bench];
    if (benchIds.some((id) => !id)) {
      ctx.addIssue({ code: "custom", message: "Number the substitutes 1, 2, 3 without gaps" });
      return z.NEVER;
    }
    return { gameweekId: form.gameweekId, captainId: form.captainId, starterIds, benchIds: benchIds as string[] };
  });

/** The squad name and kit form; colours must come from the fixed KIT_COLOURS palette. */
export const squadIdentitySchema = z
  .object({ seasonId: z.uuid(), name: squadName, pattern: z.enum(KIT_PATTERNS), primary: kitColour, secondary: kitColour })
  .transform(({ seasonId, name, pattern, primary, secondary }) => ({ seasonId, name, kit: { pattern, primary, secondary } }));

export const transferSchema = z.object({ seasonId: z.uuid(), playerOutId: z.uuid(), playerInId: z.uuid() });

export const addPlayerSchema = z.object({ seasonId: z.uuid(), playerId: z.uuid() });

export const playChipSchema = z.object({ gameweekId: z.uuid(), chip: z.enum(CHIPS) });

export const cancelChipSchema = z.object({ gameweekId: z.uuid() });

export const freeHitSwapSchema = z.object({ gameweekId: z.uuid(), playerOutId: z.uuid(), playerInId: z.uuid() });

// --- Betting ---

export const betSchema = z.object({
  matchId: z.uuid(),
  type: z.enum(["MATCH_WINNER", "TOP_SCORER", "TOP_ASSISTS"]),
  pickId: z.uuid(),
  stake: z.coerce.number().int(),
});

export const motmSchema = z.object({ matchId: z.uuid(), playerId: z.preprocess((v) => (v === "" ? null : v), z.uuid().nullable()) });

// --- Password reset ---

export const resetRequestSchema = z.object({ userId: z.uuid() });
export const resetPasswordSchema = z.object({
  token: z.string().min(1).max(200),
  password: z.string().min(8, "Use at least 8 characters").max(200),
});

// --- Social ---

/**
 * A page on this site to come back to after a form ("/matches/…#talk"): one leading slash,
 * never "//" or "/\" (which browsers treat as another site), no spaces.
 */
export const localPath = z.string().max(300).regex(/^\/(?![/\\])\S*$/);

const targetFields = { targetType: z.enum(SOCIAL_TARGETS), targetId: z.uuid(), back: localPath };

export const commentSchema = z.object({ ...targetFields, body: z.string().trim().min(1).max(SOCIAL.COMMENT_MAX_LENGTH) });

export const removeCommentSchema = z.object({ commentId: z.uuid(), back: localPath });

export const reactionSchema = z.object({ ...targetFields, reaction: z.enum(REACTIONS) });

export const voteSchema = z.object({ gameweekId: z.uuid(), playerId: z.uuid() });

const predictedGoals = z.coerce.number().int().min(0).max(PREDICTION.MAX_GOALS);
export const goalVoteSchema = z.object({ gameweekId: z.uuid(), eventId: z.uuid() });

export const propsSchema = z.object({ matchId: z.uuid(), playerId: z.uuid(), tag: z.enum(PROP_TAGS) });

export const challengeSchema = z.object({ opponentSquadId: z.uuid(), back: localPath });

export const duelResponseSchema = z.object({ duelId: z.uuid(), accept: z.enum(["true", "false"]).transform((v) => v === "true") });

export const leagueNameSchema = z.object({ name: z.string().trim().min(3).max(40) });

export const leagueCodeSchema = z.object({ code: z.string().trim().min(4).max(10).regex(/^[A-Za-z0-9]+$/) });

export const leagueIdSchema = z.object({ leagueId: z.uuid() });

export const predictionSchema = z.object({ matchId: z.uuid(), side1: predictedGoals, side2: predictedGoals, back: localPath });
