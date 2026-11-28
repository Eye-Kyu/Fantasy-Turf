/**
 * Builds a throwaway demo database that looks like a league mid-season, so the app can
 * be clicked through with realistic data. It never touches the real database: it drops
 * and recreates a separate database (DATABASE_URL with the name `street_football_demo`,
 * or DEMO_DATABASE_URL if set), applies the migrations, then plays the season through
 * the app's own services with simulated clocks, so ratings, prices, bet settlement,
 * fantasy points and audit logs are exactly what the app would produce.
 *
 *   npm run demo:seed     # (re)build the demo database
 *   npm run demo:dev      # run the app against it
 *
 * The season: gameweeks 1-3 played and locked; gameweek 4 is match day today (teams
 * locked, live scorer claimed, bets open, kick-off in about 2 hours); gameweek 5 is next
 * week with RSVPs coming in. Every account's password is DEMO_PASSWORD below.
 */
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { createDb, type Db } from "../src/db/client";
import { fantasySquads, gameDayTeams, matches, players, users } from "../src/db/schema";
import { hashPassword } from "../src/lib/auth/password";
import type { UserRole } from "../src/lib/auth/roles";
import { registerAccount } from "../src/server/accounts";
import type { Actor } from "../src/server/actor";
import { placeBet } from "../src/server/betting";
import { confirmAttendance, createGameweek, createSeason, setRsvp } from "../src/server/calendar";
import { SQUAD } from "../src/lib/constants";
import { freeHitSwap, playChip } from "../src/server/chips";
import { createSquad, getSquad, setLineup, transferPlayer } from "../src/server/fantasy";
import { getFantasyLeaderboard } from "../src/server/fantasy-points";
import { issueFine, listViolations, seedDefaultViolations } from "../src/server/fines";
import { createInvite } from "../src/server/invites";
import { createTrait, listTraits, setPlayerTraits, updateOwnProfile } from "../src/server/players";
import { claimScoring, lockGameweek, reconcileMatch, recordEvent, setManOfTheMatch } from "../src/server/scoring";
import { assignPlayer, createMatch, setPlayersPerSide } from "../src/server/teams";

const DEMO_DB_NAME = "street_football_demo"; // keep in sync with scripts/demo-dev.mjs
const DEMO_PASSWORD = "turf-demo-2026";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const at = (base: Date, offsetMs: number) => new Date(base.getTime() + offsetMs);

// ---------------------------------------------------------------- the people

interface Person {
  name: string;
  role: UserRole;
  bio?: string;
}

// Index = player number used in the gameweek scripts below.
const PEOPLE: Person[] = [
  { name: "Brian Stan Mwangi", role: "SUPER_ADMIN", bio: "Runs the league. Still thinks he has pace." },
  { name: "Nick Ngaruto", role: "ORGANIZER", bio: "Sorts the teams. Accepts bribes in chapati." },
  { name: "Jack Kadere", role: "MANAGER", bio: "Left foot only. Right foot is for standing." },
  { name: "Fella Grapher", role: "MANAGER", bio: "Takes the team photo, then takes your ankles." },
  { name: "Felix Maurice Manyeki", role: "MANAGER", bio: "Box-to-box. Mostly box." },
  { name: "Dennis Patrick Munene", role: "ORGANIZER", bio: "Keeps the fines book. Never fines himself." },
  { name: "Tony Blair", role: "MANAGER", bio: "Not that one." },
  { name: "Le Grinche", role: "MANAGER", bio: "Steals the ball and your joy." },
  { name: "Babyface Bandit", role: "MANAGER", bio: "Looks innocent. Isn't." },
  { name: "Karanu", role: "MANAGER", bio: "One name, like Ronaldinho." },
  { name: "Pash", role: "MANAGER" },
  { name: "Nesh", role: "MANAGER", bio: "Shows up for the banter, stays for the goals." },
  { name: "Gaucho", role: "MANAGER", bio: "Dribbles first, thinks later." },
  { name: "Machine Gun Kariuki", role: "MANAGER", bio: "Shoots on sight. Sometimes scores." },
  { name: "Japer Kanyi", role: "MANAGER", bio: "Shy in the group chat, loud on the pitch." },
];

const slug = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/^\.|\.$/g, "");
const emailOf = (i: number) => `${slug(PEOPLE[i]!.name)}@example.com`;
const phoneOf = (i: number) => `+2547${String(10_000_000 + i + 1)}`;

const TRAITS = [
  { name: "Finisher", category: "Attack" },
  { name: "Poacher", category: "Attack" },
  { name: "Playmaker", category: "Creativity" },
  { name: "Dribbler", category: "Creativity" },
  { name: "Wall", category: "Defence" },
  { name: "Engine", category: "Physical" },
  { name: "Speedster", category: "Physical" },
  { name: "Talisman", category: "Character" },
];
const PLAYER_TRAITS: Record<number, string[]> = {
  0: ["Talisman"], 1: ["Playmaker"], 2: ["Finisher"], 3: ["Wall"], 4: ["Engine", "Playmaker"],
  5: ["Wall"], 6: ["Speedster"], 7: ["Wall", "Engine"], 8: ["Dribbler"], 9: ["Poacher"],
  10: ["Speedster"], 11: ["Engine"], 12: ["Dribbler", "Playmaker"], 13: ["Finisher", "Talisman"], 14: ["Speedster", "Finisher"],
};

// ---------------------------------------------------------------- the gameweeks

interface Goal { scorer: number; assist?: number; minute: number }
interface Bet { by: number; type: "MATCH_WINNER" | "TOP_SCORER"; pick: "A" | "B" | number; stake: number }
interface PlayedWeek {
  teamA: number[];
  teamB: number[];
  notGoing: number[];
  /** On a team but never turned up (late drop-out). */
  dropouts?: number[];
  scorer: number;
  reconciler: number;
  goals: { A: Goal[]; B: Goal[] };
  motm: number;
  bets: Bet[];
  fines: { player: number; violation: string; note?: string }[];
}

const PLAYED: PlayedWeek[] = [
  {
    // GW1: Machine Gun Kariuki hat-trick, Team A by two.
    teamA: [1, 3, 6, 9, 13], teamB: [2, 4, 8, 12, 14], notGoing: [0, 5, 7, 10, 11],
    scorer: 10, reconciler: 0, motm: 13,
    goals: {
      A: [{ scorer: 13, assist: 9, minute: 7 }, { scorer: 13, minute: 18 }, { scorer: 6, assist: 1, minute: 33 }, { scorer: 13, assist: 3, minute: 51 }],
      B: [{ scorer: 2, assist: 4, minute: 25 }, { scorer: 14, assist: 12, minute: 44 }],
    },
    bets: [
      { by: 5, type: "MATCH_WINNER", pick: "B", stake: 20 },
      { by: 7, type: "MATCH_WINNER", pick: "A", stake: 15 },
      { by: 11, type: "TOP_SCORER", pick: 13, stake: 10 },
      { by: 5, type: "TOP_SCORER", pick: 2, stake: 10 },
      { by: 0, type: "MATCH_WINNER", pick: "A", stake: 10 },
    ],
    fines: [{ player: 9, violation: "Dissent", note: "Argued the second goal was offside. There is no offside." }],
  },
  {
    // GW2: Team B edge a 4-3; Japer drops out on the day.
    teamA: [0, 3, 5, 7, 12, 14], teamB: [2, 4, 6, 8, 11, 13], notGoing: [1, 9, 10], dropouts: [14],
    scorer: 9, reconciler: 1, motm: 12,
    goals: {
      A: [{ scorer: 12, assist: 7, minute: 9 }, { scorer: 0, assist: 3, minute: 27 }, { scorer: 12, assist: 5, minute: 48 }],
      B: [{ scorer: 13, assist: 2, minute: 14 }, { scorer: 4, assist: 6, minute: 31 }, { scorer: 13, minute: 39 }, { scorer: 8, assist: 11, minute: 55 }],
    },
    bets: [
      { by: 1, type: "MATCH_WINNER", pick: "B", stake: 25 },
      { by: 10, type: "MATCH_WINNER", pick: "A", stake: 20 },
      { by: 10, type: "TOP_SCORER", pick: 12, stake: 10 },
      { by: 1, type: "TOP_SCORER", pick: 13, stake: 15 },
    ],
    fines: [{ player: 6, violation: "Late arrival", note: "Turned up at half time with a mandazi." }],
  },
  {
    // GW3: level at 3-3 until Tony's late winner.
    teamA: [0, 2, 6, 9, 11, 14], teamB: [1, 3, 4, 7, 10, 13], notGoing: [5, 8, 12],
    scorer: 8, reconciler: 5, motm: 9,
    goals: {
      A: [{ scorer: 9, assist: 0, minute: 6 }, { scorer: 14, assist: 2, minute: 22 }, { scorer: 9, assist: 11, minute: 40 }, { scorer: 6, assist: 14, minute: 58 }],
      B: [{ scorer: 13, assist: 10, minute: 12 }, { scorer: 3, assist: 4, minute: 29 }, { scorer: 13, assist: 1, minute: 46 }],
    },
    bets: [
      { by: 5, type: "MATCH_WINNER", pick: "B", stake: 30 },
      { by: 12, type: "MATCH_WINNER", pick: "A", stake: 15 },
      { by: 12, type: "TOP_SCORER", pick: 9, stake: 10 },
    ],
    fines: [{ player: 10, violation: "Deliberate handball", note: "Claimed he was swatting a fly." }],
  },
];

// GW4 (today): teams sorted and locked, scorer claimed, bets coming in, not kicked off.
const TODAY = {
  teamA: [0, 3, 5, 8, 12, 14], teamB: [2, 4, 6, 7, 9, 13], notGoing: [1, 10], noReply: [11],
  scorer: 11,
  bets: [
    { by: 1, type: "MATCH_WINNER", pick: "B", stake: 20 },
    { by: 1, type: "TOP_SCORER", pick: 13, stake: 10 },
    { by: 10, type: "MATCH_WINNER", pick: "A", stake: 15 },
  ] as Bet[],
};
// GW5 (next week): early RSVPs only.
const NEXT_WEEK = { going: [0, 2, 4, 6, 9, 13, 14], notGoing: [11] };

// ---------------------------------------------------------------- helpers

function demoUrl(): string {
  if (process.env.DEMO_DATABASE_URL) return process.env.DEMO_DATABASE_URL;
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is not set (copy .env.example to .env)");
  const url = new URL(base);
  url.pathname = `/${DEMO_DB_NAME}`;
  return url.toString();
}

/** Drops and recreates the demo database (never the one in DATABASE_URL). */
async function recreateDatabase(url: string): Promise<void> {
  const target = new URL(url);
  const name = decodeURIComponent(target.pathname.slice(1));
  if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === target.pathname) {
    throw new Error("Refusing to reset: the demo database has the same name as DATABASE_URL's database");
  }
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Unexpected demo database name: ${name}`);
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }
}

/** The kick-off of today's match: on the hour, about two hours from now. */
function todaysKickoff(now: Date): Date {
  const k = at(now, 1.5 * HOUR);
  k.setMinutes(0, 0, 0);
  return k.getTime() < at(now, 1.5 * HOUR).getTime() ? at(k, HOUR) : k;
}

// ---------------------------------------------------------------- the seed

async function seed(db: Db): Promise<void> {
  const now = new Date();
  // Past and future game days kick off at 14:00 Nairobi (11:00 UTC); today's match is
  // pinned to about two hours from now so its teams are locked and bets are open.
  const afternoon = (days: number) => {
    const d = at(now, days * DAY + 3 * HOUR); // the UTC date of this instant + 3h is the Nairobi date
    d.setUTCHours(11, 0, 0, 0);
    return d;
  };
  const kickoffs = [afternoon(-21), afternoon(-14), afternoon(-7), todaysKickoff(now), afternoon(7)];
  const seasonStart = at(kickoffs[0]!, -14 * DAY);

  // People: the first super admin is created directly (as admin:create does), everyone
  // else registers through an invite.
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const [adminUser] = await db
    .insert(users)
    .values({ email: emailOf(0), phone: phoneOf(0), passwordHash, role: "SUPER_ADMIN", createdAt: seasonStart })
    .returning({ id: users.id });
  const [adminPlayer] = await db
    .insert(players)
    .values({ userId: adminUser!.id, displayName: PEOPLE[0]!.name, createdAt: seasonStart })
    .returning({ id: players.id });

  const actors: Actor[] = [{ userId: adminUser!.id, role: "SUPER_ADMIN" }];
  const playerIds: string[] = [adminPlayer!.id];
  for (let i = 1; i < PEOPLE.length; i++) {
    const joined = at(seasonStart, i * HOUR);
    const { token } = await createInvite(db, actors[0]!, joined);
    const account = await registerAccount(
      db,
      { email: emailOf(i), phone: phoneOf(i), password: DEMO_PASSWORD, displayName: PEOPLE[i]!.name, inviteToken: token },
      joined,
    );
    const role = PEOPLE[i]!.role;
    await db.update(users).set({ role, createdAt: joined }).where(eq(users.id, account.userId));
    await db.update(players).set({ createdAt: joined }).where(eq(players.id, account.playerId));
    actors.push({ userId: account.userId, role });
    playerIds.push(account.playerId);
  }
  const admin = actors[0]!;
  for (let i = 0; i < PEOPLE.length; i++) {
    if (PEOPLE[i]!.bio) await updateOwnProfile(db, actors[i]!, { displayName: PEOPLE[i]!.name, bio: PEOPLE[i]!.bio! });
  }

  // Catalogs.
  for (const trait of TRAITS) await createTrait(db, admin, trait);
  const traitId = new Map((await listTraits(db)).map((t) => [t.name, t.id]));
  for (const [i, names] of Object.entries(PLAYER_TRAITS)) {
    await setPlayerTraits(db, admin, playerIds[Number(i)]!, names.map((n) => traitId.get(n)!));
  }
  await seedDefaultViolations(db, admin);
  const violationId = new Map((await listViolations(db)).map((v) => [v.name, v.id]));

  // Calendar.
  const season = await createSeason(db, admin, { name: `${seasonStart.getFullYear()}/${String(seasonStart.getFullYear() + 1).slice(2)} Season`, startsOn: seasonStart.toISOString().slice(0, 10) });
  const gameweekIds: string[] = [];
  for (const kickoffAt of kickoffs) gameweekIds.push((await createGameweek(db, admin, { seasonId: season.id, kickoffAt })).id);

  // Each gameweek's format follows the teams the organizer will sort (5- or 6-a-side),
  // announced four days ahead so lineups start the right number of players.
  const formats = [...PLAYED, TODAY].map((week) => Math.max(week.teamA.length, week.teamB.length));
  for (const [g, playersPerSide] of formats.entries()) {
    await setPlayersPerSide(db, admin, { gameweekId: gameweekIds[g]!, playersPerSide }, at(kickoffs[g]!, -4 * DAY));
  }

  // Fantasy squads, built three days before gameweek 1. Prices all start at 8.0M, so any
  // eight fit the 67M budget.
  const squadBuilt = at(kickoffs[0]!, -3 * DAY);
  for (let i = 0; i < PEOPLE.length; i++) {
    const picks: number[] = [13];
    for (const step of [1, 2, 5, 7, 11, 3, 4, 6, 8, 9, 10, 12]) {
      const p = (i + step) % PEOPLE.length;
      if (!picks.includes(p)) picks.push(p);
      if (picks.length === SQUAD.SIZE) break;
    }
    await createSquad(db, actors[i]!, { seasonId: season.id, playerIds: picks.map((p) => playerIds[p]!) }, squadBuilt);
    // A squad only scores gameweeks that locked after it existed.
    await db.update(fantasySquads).set({ createdAt: squadBuilt }).where(eq(fantasySquads.userId, actors[i]!.userId));
  }

  /** Everyone sets a lineup: the best-rated start (as many as the format), best-rated starter captains. */
  async function setLineups(gameweekIndex: number, when: Date) {
    for (let i = 0; i < PEOPLE.length; i++) {
      if ((i + gameweekIndex) % 4 === 0) continue; // some managers never touch it (lineup carries over)
      const squad = await getSquad(db, actors[i]!.userId, season.id);
      if (!squad) continue;
      const ranked = [...squad.players].sort((a, b) => b.rating - a.rating || b.price - a.price);
      const starters = ranked.slice(0, formats[gameweekIndex]).map((p) => p.id);
      const captain = starters[(i + gameweekIndex) % 3 === 0 ? 1 : 0]!;
      await setLineup(db, actors[i]!, { gameweekId: gameweekIds[gameweekIndex]!, starterIds: starters, benchIds: ranked.slice(formats[gameweekIndex]).map((p) => p.id), captainId: captain }, when);
    }
  }

  /**
   * A few managers play chips: Triple Captain in gameweek 2, Bench Boost and a Free Hit
   * (swapping their cheapest player for the dearest anyone can afford) in gameweek 3.
   */
  async function playChips(gameweekIndex: number, when: Date) {
    const gameweekId = gameweekIds[gameweekIndex]!;
    if (gameweekIndex === 1) await playChip(db, actors[0]!, { gameweekId, chip: "TRIPLE_CAPTAIN" }, when);
    if (gameweekIndex !== 2) return;
    await playChip(db, actors[3]!, { gameweekId, chip: "BENCH_BOOST" }, when);
    await playChip(db, actors[7]!, { gameweekId, chip: "FREE_HIT" }, when);
    const squad = (await getSquad(db, actors[7]!.userId, season.id))!;
    const cheapest = [...squad.players].sort((a, b) => a.price - b.price)[0]!;
    const market = await db.select({ id: players.id, price: players.price }).from(players);
    const target = market
      .filter((p) => !squad.players.some((s) => s.id === p.id) && Number(p.price) <= cheapest.price + squad.bank)
      .sort((a, b) => Number(b.price) - Number(a.price))[0];
    if (target) await freeHitSwap(db, actors[7]!, { gameweekId, playerOutId: cheapest.id, playerInId: target.id }, when);
  }

  /** A few managers use their transfer: sell the weakest, buy the best they can afford. */
  async function makeTransfers(managers: number[], when: Date) {
    const market = await db.select({ id: players.id, price: players.price, rating: players.rating }).from(players);
    market.sort((a, b) => b.rating - a.rating);
    for (const i of managers) {
      const squad = await getSquad(db, actors[i]!.userId, season.id);
      if (!squad) continue;
      const weakest = [...squad.players].sort((a, b) => a.rating - b.rating)[0]!;
      const budget = squad.bank + weakest.price;
      const target = market.find((p) => !squad.players.some((s) => s.id === p.id) && Number(p.price) <= budget);
      if (target) await transferPlayer(db, actors[i]!, { seasonId: season.id, playerOutId: weakest.id, playerInId: target.id }, when);
    }
  }

  /** RSVPs, teams sorted by an organizer, and the scorer's claim: everything up to kick-off. */
  async function prepareMatch(gameweekIndex: number, week: { teamA: number[]; teamB: number[]; notGoing: number[]; scorer: number }) {
    const kickoffAt = kickoffs[gameweekIndex]!;
    const gameweekId = gameweekIds[gameweekIndex]!;
    for (const p of [...week.teamA, ...week.teamB]) {
      await setRsvp(db, actors[p]!, { gameweekId, playerId: playerIds[p]!, status: "GOING" }, at(kickoffAt, -(48 - p) * HOUR));
    }
    for (const p of week.notGoing) {
      await setRsvp(db, actors[p]!, { gameweekId, playerId: playerIds[p]!, status: "NOT_GOING" }, at(kickoffAt, -(40 - p) * HOUR));
    }
    const sorter = week.teamA.includes(1) || week.teamB.includes(1) ? actors[5]! : actors[1]!;
    const sortedAt = at(kickoffAt, -20 * HOUR);
    const { id: matchId } = await createMatch(db, sorter, gameweekId, sortedAt);
    const teams = await db.select().from(gameDayTeams).where(eq(gameDayTeams.matchId, matchId));
    const teamId = { A: teams.find((t) => t.name === "Team A")!.id, B: teams.find((t) => t.name === "Team B")!.id };
    for (const p of week.teamA) await assignPlayer(db, sorter, { teamId: teamId.A, playerId: playerIds[p]! }, sortedAt);
    for (const p of week.teamB) await assignPlayer(db, sorter, { teamId: teamId.B, playerId: playerIds[p]! }, sortedAt);
    await claimScoring(db, actors[week.scorer]!, matchId, at(kickoffAt, -150 * 60 * 1000));
    return { matchId, teamId };
  }

  async function placeBets(bets: Bet[], matchId: string, teamId: { A: string; B: string }, when: Date) {
    for (const bet of bets) {
      const pickId = bet.pick === "A" || bet.pick === "B" ? teamId[bet.pick] : playerIds[bet.pick]!;
      await placeBet(db, actors[bet.by]!, { matchId, type: bet.type, pickId, stake: bet.stake }, when);
    }
  }

  // Gameweeks 1-3: played, reconciled and locked.
  for (let g = 0; g < PLAYED.length; g++) {
    const week = PLAYED[g]!;
    const kickoffAt = kickoffs[g]!;
    const gameweekId = gameweekIds[g]!;
    if (g > 0) await makeTransfers(g === 1 ? [2, 6, 10] : [3, 8, 12, 14], at(kickoffAt, -3 * DAY));
    await setLineups(g, at(kickoffAt, -26 * HOUR));
    await playChips(g, at(kickoffAt, -25 * HOUR));
    const { matchId, teamId } = await prepareMatch(g, week);
    await placeBets(week.bets, matchId, teamId, at(kickoffAt, -90 * 60 * 1000));

    // The live scorer records the match as it happens.
    const scorer = actors[week.scorer]!;
    const fullTime = at(kickoffAt, 65 * 60 * 1000);
    let n = 0;
    for (const side of ["A", "B"] as const) {
      for (const goal of week.goals[side]) {
        const occurredAt = at(kickoffAt, goal.minute * 60 * 1000);
        const goalId = crypto.randomUUID();
        await recordEvent(db, scorer, { matchId, clientId: goalId, type: "GOAL", playerId: playerIds[goal.scorer]!, relatedClientId: null, occurredAt }, fullTime);
        if (goal.assist !== undefined) {
          await recordEvent(db, scorer, { matchId, clientId: crypto.randomUUID(), type: "ASSIST", playerId: playerIds[goal.assist]!, relatedClientId: goalId, occurredAt }, fullTime);
        }
        n++;
      }
    }

    // After the final whistle: attendance, fines, man of the match, reconcile, lock.
    const organizer = actors[week.reconciler]!;
    for (const p of [...week.teamA, ...week.teamB]) {
      await confirmAttendance(db, organizer, { gameweekId, playerId: playerIds[p]!, attended: !week.dropouts?.includes(p) });
    }
    const finesBy = actors[week.reconciler === 5 ? 1 : 5]!;
    for (const fine of week.fines) {
      await issueFine(db, finesBy, { gameweekId, playerId: playerIds[fine.player]!, violationTypeId: violationId.get(fine.violation)!, matchId, note: fine.note });
    }
    await setManOfTheMatch(db, organizer, matchId, playerIds[week.motm]!);
    await reconcileMatch(db, organizer, matchId, at(kickoffAt, 2 * HOUR));
    await lockGameweek(db, organizer, gameweekId, at(kickoffAt, 3 * HOUR));
    console.log(`Gameweek ${g + 1}: ${week.goals.A.length}-${week.goals.B.length}, ${n} goals, locked`);
  }

  // Gameweek 4: today. Teams locked, scorer claimed, bets open until kick-off.
  await makeTransfers([2, 9], at(kickoffs[3]!, -2 * DAY));
  await setLineups(3, at(kickoffs[3]!, -26 * HOUR));
  const today = await prepareMatch(3, TODAY);
  await placeBets(TODAY.bets, today.matchId, today.teamId, now);
  console.log(`Gameweek 4: kick-off ${kickoffs[3]!.toLocaleString("en-KE", { timeZone: "Africa/Nairobi" })} (Nairobi), bets open`);

  // Gameweek 5: next week, RSVPs trickling in.
  for (const p of NEXT_WEEK.going) await setRsvp(db, actors[p]!, { gameweekId: gameweekIds[4]!, playerId: playerIds[p]!, status: "GOING" }, now);
  for (const p of NEXT_WEEK.notGoing) await setRsvp(db, actors[p]!, { gameweekId: gameweekIds[4]!, playerId: playerIds[p]!, status: "NOT_GOING" }, now);

  // Freeze and cache the fantasy lineups of the locked gameweeks, as the first page view would.
  const standings = await getFantasyLeaderboard(db, season.id);
  console.log(`Fantasy leader: ${standings[0]?.manager ?? "?"} (${standings[0]?.total ?? 0} pts)`);
  const matchCount = await db.select({ id: matches.id }).from(matches);
  console.log(`Seeded ${PEOPLE.length} users, ${matchCount.length} matches.`);
}

async function main(): Promise<void> {
  const url = demoUrl();
  await recreateDatabase(url);
  const db = createDb(url);
  try {
    await migrate(db, { migrationsFolder: "./drizzle" });
    await seed(db);
    console.log(`\nDemo database "${new URL(url).pathname.slice(1)}" is ready. Run: npm run demo:dev`);
    console.log(`Sign in with any player's email or phone and the password: ${DEMO_PASSWORD}`);
    console.log(`Super admin: ${emailOf(0)}  Organizers: ${emailOf(1)}, ${emailOf(5)}`);
  } finally {
    await db.$client.end();
  }
}

main().catch((error: Error) => {
  console.error(error);
  process.exit(1);
});
