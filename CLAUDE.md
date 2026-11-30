# Street Football Fantasy League — Project Spec

Working spec for an FPL-style fantasy platform for a weekly informal small-sided
street football group in Nairobi. Read this before making architectural decisions.
It records what is locked, what is adopted-but-tunable, what is deferred, and what is
still open. Code-level conventions live in `CODING_STANDARDS.md` (that file wins on
process).

## Overview

Players play weekly 4–6-a-side street football on a smaller pitch under house rules
(no player may enter the D except at the start of their team's possession). Unlike
FPL, there are **no fixed real-world teams**: the organizer sorts whoever shows up
into ad hoc teams on game day. The platform supports fantasy squads, live scoring,
manual fines and stat tracking on top of that fluid weekly reality.

**Phase 1 scope: local-first, single group (Nairobi), self-hosted.** Deliberately
minimal: several rules were scoped out for now and are listed under **Deferred**.

## Vocabulary (use exactly in code)

"Team" is overloaded, so never use the bare word in code or schema:

- **game-day team** (`GameDayTeam`): ephemeral weekly grouping that generates events.
- **fantasy squad** (`FantasySquad`): a manager's persistent roster of real players.
- **manager**: a user who owns a fantasy squad. Every manager is also a **player**
  profile (same person), but the two roles are separate records.
- **gameweek** (`Gameweek`): one weekly game day, belonging to a **season**.
- **fine** (`Fine`): a manual points deduction for a violation.
- **matchday points** (what a player earned on the pitch, `getGameweekPoints`) vs **fantasy points**
  (what that player gave a squad: captain, bench, chips; `LineupPlayerScore.points`). Two badge
  styles (`PointsBadge kind="matchday|fantasy"`); a `PointsStrip` under the masthead shows both.

## Roles and permissions

| Role | Can do |
| --- | --- |
| `SUPER_ADMIN` | Everything an organizer can, plus: **set player traits** (only this role may), manage users and roles |
| `ORGANIZER` | Sort, rename and copy game-day teams (until the lock), confirm attendance, issue and void fines, decide appeals on fines someone else issued, adjust season points, reconcile matches (including adding a missed event), remove anyone's match comment |
| `MANAGER` | Own a fantasy squad, RSVP, view profiles, place bets, comment and react on matches, vote for player of the week, appeal their own fines once |

Enforce permissions at the API boundary, never in the UI alone. The rules live in one
place, `src/lib/auth/permissions.ts` (`can(role, action)`), and every service function
checks the actor itself, so a page cannot forget the check.

**Played** (decided): everyone an organizer marked present counts as having played (a recorded
event also proves presence). **Squads created after a lock score nothing for that gameweek** (decided).

Registration is **invite-only**: organizers and the super admin create single-use invite
links (`/admin/invites`, valid 7 days) and share them (e.g. on WhatsApp). Registering
always creates a `MANAGER`. Players sign in with email **or** phone number (stored in
+254… form, see `src/lib/phone.ts`). The first super admin is created on the server with
`npm run admin:create`; later role changes use `npm run admin:promote`.

Security in place: scrypt password hashes, hashed session and invite tokens, HttpOnly
SameSite cookies, sign-in lockout (5 failures per identifier per 15 minutes, in
`src/lib/auth/policy.ts`), constant-time-ish rejection of unknown accounts, and browser
security headers in `next.config.ts`. Email verification is deliberately not needed
because only invited people can register. **Password reset** is organizer-issued: `/admin/resets` creates a one-time link
(24 hours, newest link only) that the organizer sends privately; using it ends all the
person's sessions and clears their lockout. Organizers can reset managers, only a super
admin can reset organizers and admins.

## Core rules

- No fixed teams; the organizer sorts the players who RSVP'd into teams.
- Games are weekly (one gameweek per match day).
- No player may enter the D, attacking or defending, except at the start of their
  team's possession. This is **not tracked as a live event**; a breach is fined
  manually (see Fines).
- Goals and assists are the primary scoring measures.

## Seasons, deadlines and attendance

- A **season** groups gameweeks; leaderboards, awards and fantasy points reset per
  season, player career stats do not.
- Each gameweek has a `kickoffAt`. **Game-day teams lock, and RSVPs close, 3 hours
  before kick-off** (`TEAM_LOCK_HOURS_BEFORE_KICKOFF`, derived with `teamsLockAt`, not
  stored). Nobody is moved after the lock.
- The **lineup deadline** (fantasy transfers, captain, bench order) **equals the team
  lock** (decided): one moment, derived with `teamsLockAt`, nothing stored. Because
  teams may be sorted before the lock, managers can sometimes see them while still
  choosing a lineup; that is accepted.
- RSVPs are **compulsory** (decided): Going, Coming late (`GOING_LATE`, counts as going; marked
  attended it gets an automatic Late arrival fine, `syncLateArrivalFines`) or Not going. On match day
  (Nairobi date) until the lock, someone who has not answered sees only the RSVP gate
  (`rsvpGateGameweek`, `src/app/rsvp-gate.tsx`). Not answering by the lock costs −10
  (`BONUS_POINTS.NO_RSVP`, `src/lib/scoring/no-rsvp.ts`), shown under Deductions.
- Players RSVP weekly (`Attendance`: going / not going / no response). On game day the
  organizer confirms who actually **attended**; only attended players can score.
- A fantasy player who did not attend scores 0 from play. If a starter did not attend,
  the highest-priority bench player who attended is **auto-substituted** (bench order
  set by the manager). Auto-sub never takes a starter who attended. Fines still apply
  to a player who did not attend (e.g. a no-show after confirming).

## Sorting players into teams (current)

Manual. Between the RSVP list and the lock the organizer assigns players to game-day
teams. There is no automatic balancing and **no trait rules**: how the organizer
decides is outside the app. The app only enforces: one team per player per match
(database constraint), only RSVP'd-going players, no team over the gameweek's format, and
no changes after the lock.

**Format** (decided): each gameweek is 4-, 5- or 6-a-side (`gameweeks.playersPerSide`,
default 4, range in `PLAYERS_PER_SIDE`, database check). Organizers set it on the teams page
until the lock; a team may not go over it, and the format cannot drop below a team's current
size. A team under the format is allowed (people drop out) and is marked "Short". The format
also sets how many players every fantasy lineup starts that week.

Each gameweek has one or more **matches** (numbered); each match has its own two
game-day teams (default names "Team A" / "Team B"), so the same players can be regrouped
between matches. Marking a player Not going removes them from every team that week.

If someone drops out after the lock the teams are not re-sorted; they play short and the
player takes the **late drop-out deduction (−7)** (decided). In fantasy it counts like a fine,
and in ratings they get the Going-but-no-show penalty.

## Traits and ratings

- **Traits** (scorer, talisman, last-man defender, ...) are descriptive attributes on
  a player, grouped by category. **Only `SUPER_ADMIN` may set them.** They do not
  affect sorting for now.
- Every player has a numeric **rating** (Elo-style), updated after each gameweek locks
  from team results and personal goal involvement; history is kept (`PlayerRating`).
  For now it drives only the starting/floating **fantasy price**.
- Rating constants (K-factor, starting rating, team aggregation) are tunable and not
  yet validated against real games.

## Fantasy squads and transfers

- Every squad has a **name** (3-24 chars) and a **kit** (pattern plus two colours from `KIT_COLOURS`),
  edited on Pick Team (`KitEditor`, `updateSquadIdentity`). Fantasy tabs are Points (default while a
  gameweek is live; arrows step through gameweeks with `?gw=`, average and highest, FPL-style pitch
  `LineupPitch`), Pick Team (plates show last gameweek's matchday points) and Transfers. Tapping a
  shirt opens `/players/[id]/gameweeks/[gwId]` as a sheet: matchday points line by line, then the
  fantasy line (`src/server/player-gameweek.ts`).

Fantasy squads are fully decoupled from game-day teams.

- **Squad size**: 8 (`SQUAD.SIZE`, the largest format plus a bench of two). Each gameweek
  starts as many players as its format and benches the rest (bench of 4, 3 or 2).
  **Transfer limit**: 1 per gameweek.
- **Captain**: one starter per gameweek scores 2x (change at lineup deadline).
- **Budget 67M** per squad (`FANTASY_BUDGET`; was 50M for 6 players, migration 0013 gave
  existing squads the extra 17M). Squads with fewer than 8 players fill the empty places
  from `/fantasy` without using a transfer (`addPlayer`). Price = 8.0M at rating 1000, +1M per
  50 rating, clamped 4-15M; recomputed when a gameweek locks (`src/lib/rating.ts`).
  Transfers sell and buy at current prices; the squad keeps a `bank`.
- **Rating deltas per gameweek** (`RATING` in constants): goal +10, assist +6, played +4,
  attendance streak +2 per consecutive gameweek (cap +8), RSVP Going but no-show -12,
  other absence -4, each fine point -5; clamped 600-1500. Applied once, inside
  `lockGameweek` (`src/server/ratings.ts`).
- **Lineups** are per gameweek; the deadline is the team lock. `src/server/fantasy.ts`
  copies the previous lineup forward for squads that did not touch it, and creating a
  lineup first creates any missing earlier ones, so the copy is always of the week before.
  A lineup is fitted to its gameweek's format whenever it is read (`fitLineup`): extra
  starters drop to the end of the bench (never the captain), missing ones come up from
  the bench in order. A starter who did
  not play is replaced by the first bench player who played (`src/lib/fantasy.ts`).
  Fantasy points are computed on demand (`fantasy-points.ts`); the leaderboard counts
  locked gameweeks only. Pages: `/fantasy`, `/fantasy/leaderboard` (rows expand to the last
  gameweek's counted players with their fantasy points, chip, View team and Compare).

## Chips

FPL-style chips (decided), in `src/server/chips.ts`, scoring in `scoreLineup`:

- **Triple Captain**: the captain scores 3x instead of 2x.
- **Bench Boost**: every bench player's points count too, so there are no auto-subs that week.
- **Free Hit**: unlimited swaps for that gameweek only, as long as the lineup costs no more
  than the squad is worth (roster at today's prices plus the bank). The roster does not
  change, normal transfers and fill-ups wait until the week is over, and the next gameweek
  goes back to the squad. Cancelling a Free Hit rebuilds the lineup from the squad.

Each chip once per season and one per gameweek (unique constraints on `fantasy_chips`),
played on the open gameweek only, and cancellable until the lineup deadline. Wildcard was
considered and left out. The chip shows on revealed squads and the fantasy leaderboard.

## Data capture and integrity

Two capture paths run together so nothing is missed:

- **Fines on the scoring screen**: organizers fine from the scoring app too, queued offline with a
  client UUID (`fines.client_id`, unique) like events. Match and review pages show a **score sheet**
  per team (`getMatchScoreSheet` in `src/server/points.ts`): G, A, Def, bonus, fines by name, points.
- **Live scoring** (PWA, offline-first): events tapped during the match. Pitch
  connectivity is unreliable, so events queue locally and sync later. Every event
  carries a client-generated UUID so retries cannot double-count; an **undo** action
  voids the last event (a void, never a hard delete). Event types: goal, assist, save,
  key tackle.
- **Post-match reconciliation**: review pass against the live log before the gameweek
  is finalized and locked.

Integrity rules (managers are also players and bettors, so conflicts exist):

- Live scoring and reconciliation are done by any teammate not playing in that match,
  or a third party. Nobody may score or reconcile a match they play in.
- Every event create/void/edit writes an **audit log** row (who, when, before/after).
- Once reconciliation is confirmed the gameweek is **locked** (`lockedAt`); further
  changes need an organizer override and are audited.
- Nobody may bet on a match they play in.

## Scoring rubric

| Event | Points | Notes |
| --- | --- | --- |
| Goal | **+2** | Locked |
| Assist | **+1** | Locked |
| Team goal-difference bonus | **+1 to every player on the team** | Once per match, when a team leads by 2+ at any point (running score, not full-time) |
| Low-concede band | **+2 to every player on the team** | Decided: a side that concedes 2 or fewer in a match (`LOW_CONCEDE`); shows in the points table's Def column |
| Save / key tackle | **+1** | Decided, so defenders and keepers are worth picking |
| Man of the match | **+5** | One per match, chosen by an organizer on the match page; only counts if they played |
| Late drop-out | **−7** | On a team but did not play, counted once the match is reconciled; shows in the points table's Deductions column |
| Fines | − per fine | Issued manually, see below |

Every value lives in `src/lib/constants.ts`. Points tables explain each total line by line (tap a name).

## Fines (manual deductions)

Rule breaking is **not** an automatic penalty. An organizer issues a **fine**: pick a
violation from the catalog, optionally the match and a note; the deduction (positive
points, copied from the catalog at issue time but overridable) is subtracted from that
player's gameweek score. Fines are voided, never deleted, and record who issued and
who voided them. The catalog (`ViolationType`) is seeded from `DEFAULT_VIOLATIONS` in
`src/lib/violations.ts` and editable afterwards.

**Decided:** fines deduct points, not money, in the three tiers below.

Standard catalog (tiers agreed; organizers can edit or add violations afterwards):

| Tier | Pts | Violations |
| --- | --- | --- |
| Minor | 1 | Entering the D; Deliberate handball; Time wasting; Dissent; Late arrival |
| Major | 2 | No-show after confirming; Reckless challenge; Abusive language; Tactical foul; Playing for the wrong team; Leaving the pitch unannounced |
| Serious | 3 | Violent conduct; Threats or harassment; Abandoning the match; Tampering with match records |

## Betting

Points-based virtual currency, **not real money** (keeps v1 outside Kenyan gambling
licensing). Built in step 10 with these defaults (all tunable in `BETTING`,
`src/lib/constants.ts`):

- Everyone starts a season with 100 points and gets +10 for each gameweek that locks
  after they joined. Balance is computed (start + allowance - stakes + returns), never stored.
- Bets are per match: match winner, top scorer, top assister. Open from the team lock
  until kick-off; stake 1-50 points, one bet per type per match.
- Pooled payouts (no odds to set): winners share all stakes on that bet in proportion
  to their stake. Nobody won, everybody won, a drawn match, or no goals/assists: all
  stakes are refunded (status VOID). Tied top scorers all win.
- You can't bet on a match you play in or score.
- Settled automatically inside `lockGameweek` (`settleGameweekBets`, idempotent).
- Page: `/bets` (bets for the open gameweek plus a points table).

## Notifications

WhatsApp is where the group lives, but **no paid Business API for now** (decided). Instead
the app prepares messages for an organizer to paste or open in WhatsApp (`wa.me` links):
a "teams are set" message on the teams page, a result summary and a PNG result card on
each match page (`src/lib/share.ts`). Automatic RSVP polls are not built; organizers get an RSVP nudge message to paste instead. In-app
notifications (the masthead bell, `/notifications`) cover fines, appeals, comments on your matches, a gameweek going final and settled bets.

**Phone notifications** (decided: Web Push, free, no WhatsApp API): every notification is also
pushed to the person's subscribed devices once (`notifications.pushedAt`), unless they muted its
group (reminders, talk, results, fines; `PUSH_GROUPS` in `src/lib/notification-kinds.ts`). VAPID and
the aes128gcm encryption are done with Node's crypto in `src/lib/push.ts` (no dependency; tested
against RFC 8291's example). Delivery runs after every form action (`after()`), from
`/api/cron/push` (call every 10-15 minutes with `Bearer $CRON_SECRET`) and at most every 5 minutes
from home page views (`src/server/push-runner.ts`). Scheduled reminders (`queueReminders` in
`src/server/push.ts`, each once per person via `notifications.dedupeKey`): RSVP nudge 6 hours before
the lock, fantasy deadline 2 hours before it, "teams are out" at the lock, "kick-off in an hour".
Keys come from `npm run push:keys`; without them push is off. iPhones need the app installed.

## Social features

Social only: none of these change points, ratings or bets (`src/server/social.ts`, rules in
`src/lib/social.ts`, limits in `SOCIAL` in constants).

- **Talk** (`src/server/talk.ts`, UI in `src/app/social/`): reactions (fire, goat, clap, laugh,
  shock; tap to toggle, one of each per person, shown at once) and comments up to 280 characters
  on any social target: a match (its Banter), a goal or other event, a transfer, a fine or a
  gameweek (`SOCIAL_TARGETS` in `src/lib/domain.ts`). Authors remove their own, organizers anyone's
  (`moderateComments`); removal is soft. **@mentions** (`mentionSegments` in `src/lib/social.ts`:
  display, short or shirt name; a name two players share mentions nobody) notify the person;
  the target's owner and the thread hear about other comments. Reply starts the box with "@Name".
- **Player of the week**: anyone signed in votes for one player who played that gameweek
  (not themselves), from kick-off until 48 hours later, and may change their vote while it is
  open. The running count is hidden until it closes; ties are shared.
- **Score predictions** (`src/server/predictions.ts`, rules in `src/lib/predictions.ts`): anyone predicts
  each match's score on the gameweek page until kick-off (changeable; hidden from others until then).
  Exact score +3, right result +1 (`PREDICTION`), counted once the match is reconciled, in a season
  table at `/predictions` (a Table tab). Players may predict their own matches: it is only for fun.
  Results in the feed name who called the exact score.
- **Goal of the week** (`castGoalVote` in `src/server/social.ts`): like player of the week (same window,
  count hidden until it closes, ties shared), but for one of the gameweek's goals, never your own.
  The winner shows on the gameweek page and as a feed item.
- **Props** (`src/server/props.ts`): from kick-off until the vote closes, a player on a team in a match
  gives one teammate on the same side a tag (`PROP_TAGS`: The Wall, Engine, Magic feet, Leader,
  Sniper, Vision), changeable; the teammate is notified when it changes. Badges collect on the
  profile and player card.
- **Achievements** (rules in `src/lib/achievements.ts`, awarding in `src/server/achievements.ts`): badges
  stored once per player, kind and key: first goal, hat-trick (per match), 10 goals and 10 assists in a
  season, 5 gameweeks in a row, 10 appearances, man of the match, perfect prediction week (awarded inside
  `lockGameweek`, re-awarded for that gameweek after a post-lock correction), and player of the week
  (when its vote closes, from the scheduled push work). New badges notify the player and appear in the
  feed (social target `ACHIEVEMENT`), on the profile and the player card.
- **Duels** (`src/server/duels.ts`): challenge another manager from the head-to-head page for the open
  gameweek; they accept or decline before its lineup deadline; one duel per pair per gameweek. The higher
  fantasy score wins (computed, not stored), shown on the fantasy Points tab and in the feed once locked.
- **Mini-leagues** (`src/server/leagues.ts`): private fantasy tables. Create one, share its 6-character
  code or `/fantasy/leagues/join/[code]` link (WhatsApp button); the table is the season standings cut to
  members, visible only to them. Up to 20 leagues each; an owner leaving hands it to the longest member,
  the last one out closes it.
- **Game-day photos** (`src/server/photos.ts`, UI in `src/app/photos/`): from the team lock, anyone adds
  photos to a gameweek's wall (up to 10 each per gameweek), tagging who is in them (tagged players are
  notified). The phone shrinks a photo before sending; the server re-encodes it with `sharp` (upright,
  long side 1600px, WebP, metadata gone) plus a 480px square thumbnail, both stored in the database and
  served at `/api/photos/[id]`. Each photo is a feed item and social target (`PHOTO`); its uploader or
  an organizer removes it (softly).
- **Gameweek in review** on the gameweek page once it has kicked off (`src/server/recap.ts`):
  results, player of the week, top scorer, top assists, most points, best fantasy squad (once
  locked) and fines, as a WhatsApp message (`gameweekRecapText` in `src/lib/share.ts`) and a
  PNG at `/api/gameweeks/[id]/card`.
- **Group photo**: an organizer marks one wall photo per gameweek (`is_group_photo`, `setGroupPhoto`);
  `getGroupPhotoId` falls back to the newest. It heads the gameweek page and sits behind the match
  scoreboard, home results and both PNG cards (`groupPhotoBackground`, JPEG because next/og has no WebP).
- **Revealed squads**: any manager's lineup for a gameweek whose deadline has passed, from the
  fantasy leaderboard (`/fantasy/squads/[id]`); the open gameweek stays private.
- **Home**: one raised **game-day card** for the gameweek that kicked off in the last 48 hours,
  else the next one (`pickHomeGameweek`), in four phases (`homePhase` in `src/lib/gameweek.ts`):
  RSVP and pick your team until the lock, teams out and bets until kick-off, live for 3 hours
  (`LIVE_HOURS`, or until the gameweek locks), then results and the vote. Below it **the touchline**,
  a feed of goals, results, fines, transfers, player of the week, price moves and bet winners,
  newest first, each with reactions and a comment count (`src/server/feed.ts`, merged and paged by
  `mergeFeed` in `src/lib/feed.ts`, `FEED.PAGE_SIZE` per page, "Show earlier" pages by time).
  Goals, transfers and fines have their thread at `/talk/[type]/[id]`; matches and gameweeks keep theirs.
- **Masthead**: signed in, the top bar shows the player's own name and picture, which open the Me menu
  (profile, bets, notifications, sign out). Four sections: Home, Games, Fantasy, Table; Table holds
  points, awards and players as tabs (`TableNav` in `src/app/components.tsx`).
- **Look and themes**: colour roles are tokens in `src/app/tokens.css`: green ground, purple controls,
  white ink and raised card. Dark (night pitch) is the default; `[data-theme="light"]` on `<html>` is a
  white sideline with deep-green cards. The sun/moon toggle in the masthead (`src/app/theme-toggle.tsx`)
  sweeps the new theme in as a circle from the button (a view transition; a cross-fade where unsupported,
  instant with reduced motion) and stores it in the `theme` cookie, which the layout reads so pages
  arrive in it; with no cookie a tiny inline script follows the device setting before first paint.
  The footer credits Studio Mizani (https://studiomizani.com/).
- **Faces**: every `Avatar` points at `/api/players/[id]/picture`, which draws initials for someone
  without a picture (`initialsAvatarSvg` in `src/lib/names.ts`).

## Player profiles and awards

Profile pictures are stored in the database (`player_pictures`, bytea), not on disk: each
upload is resized to 256x256 WebP with `sharp`, which strips metadata and rejects non-images,
and served by `/api/players/[id]/picture` to signed-in users (works the same on Supabase
or any Postgres). Profile: career/season totals, **best partnerships** (goal-assist pairs from linked
events, query/materialized view), **streaks** (cached on the player, recomputed on
lock), traits, rating history, fines, bet history, editable picture. Season awards:
golden boot, top assister, best partnership, longest streak, player of the month.

## Database

PostgreSQL (relationship- and aggregation-heavy, consistency matters, small volume).
Postgres is the single source of truth; add Redis only if live streaming or leaderboard
caching proves necessary.

### Core tables

Defined in `src/db/schema/` (one file per domain); keep this table in sync with it.

| Table | Purpose |
| --- | --- |
| `users` | Login identity; role (manager / organizer / super admin) |
| `players` | Player profile, picture, bio, current rating, price, cached streak |
| `traits`, `player_traits` | Trait catalog (name, category) and links; editable by super admin only |
| `player_ratings` | Rating history per player per gameweek |
| `seasons` | Season grouping; start/end |
| `gameweeks` | Weekly game day: `kickoffAt` (lock and lineup deadline are derived from it), locked flag, format (`playersPerSide`, 4-6) |
| `attendances` | RSVP status and confirmed-attended flag per player per gameweek |
| `matches` | Matches within a gameweek |
| `game_day_teams`, `game_day_team_players` | Ephemeral teams and their members; `side` (1 or 2) fixes a team's kit colour so renaming never reorders it |
| `match_events` | Goal / assist / save / key tackle; client UUID; voided flag; links assist to goal (DB checks: an assist always has a goal, one live assist per goal) |
| `event_audit_logs` | Who changed what and when, before/after |
| `violation_types` | Catalog of fineable violations with default deduction |
| `fines` | Manual deductions: player, gameweek, violation, points, issuer, void state, optional `client_id` from the offline scoring app |
| `fantasy_squads`, `fantasy_squad_players` | A manager's persistent 8-player roster for a season; squad name and kit (pattern, primary, secondary) |
| `fantasy_lineups`, `fantasy_lineup_players` | Per-gameweek snapshot frozen at the lock: starter/bench slot, bench order, captain, cached points |
| `transfers` | Transfer history; unique per squad per gameweek enforces the 1-transfer limit |
| `fantasy_chips` | Chips played: squad, gameweek, chip; unique per squad and chip (once a season) and per squad and gameweek (one at a time) |
| `bets` | Points-based bets and resolution |
| `point_adjustments` | Manual season leaderboard points (bonus or penalty) with a reason; voided, never deleted |
| `social_comments`, `social_reactions` | Talk on any social target (type + id, no foreign key; a match deleted before the lock takes its talk with it): short comments (soft-removed) and one reaction of each kind per person. Migration 0016 moved the old match banter here |
| `player_of_week_votes` | One player of the week vote per user per gameweek |
| `attendance_audit_logs` | Organizer changes to someone else's RSVP or attendance: who, when, before and after |
| `fine_appeals` | One appeal per fine: reason, status (open, upheld, rejected), who decided and their reply |
| `match_predictions` | One score prediction per person per match (side 1 and side 2 goals), until kick-off |
| `goal_of_week_votes` | One goal of the week vote per user per gameweek (a goal event) |
| `props` | One props tag per giver per match, to a teammate on their side |
| `achievements` | Badges earned: player, kind, key (career, season, match or gameweek), the gameweek that earned it |
| `duels` | Fantasy duels: gameweek, challenger and opponent squads, status (pending, accepted, declined) |
| `mini_leagues`, `mini_league_members` | Private fantasy tables per season (name, join code, owner) and who is in them |
| `gameweek_photos`, `photo_tags` | Game-day photos (WebP full size and thumbnail in bytea, caption, soft removal, one group photo per gameweek) and who is in each |
| `notifications` | In-app notifications (kind, text, link, read time) shown under the masthead bell; `pushed_at` once handed to push, `dedupe_key` for scheduled reminders |
| `push_subscriptions`, `push_mutes` | Devices that turned on phone notifications (endpoint and keys), and the notification groups a person muted |

## Tech stack (local-first)

| Layer | Choice | Why |
| --- | --- | --- |
| Database | PostgreSQL, self-hosted | Matches schema decision |
| App | **Next.js (App Router) full-stack**, TypeScript | One deployable; route handlers and server actions replace a separate Express/Fastify API, so validation lives in one place |
| ORM | **Drizzle ORM** (`pg` driver) + drizzle-kit | Schema is plain TypeScript in `src/db/schema/`; migrations are SQL files in `drizzle/`; no engine binaries to download, so it works on locked-down networks |
| Live scoring | Same app, mobile PWA route with offline queue | No separate native app |
| Validation | Zod, shared by client and server | Single source of truth for input rules |
| Auth | Own minimal session auth: email + password (scrypt from Node's `crypto`), sessions in the `sessions` table, cookie holds a random token and the database stores only its SHA-256 hash | Enough at this scale, no extra dependency; the role is read fresh on every request so role changes apply immediately |
| Tests | Vitest | Fast unit tests for scoring/fines/rating logic |
| Hosting | Homelab behind a tunnel (Cloudflare Tunnel or Tailscale); VPS as fallback | Near-zero cost |
| Backups | Automated nightly `pg_dump` to a second location | Losing a season of stats is unacceptable |

## Deferred (scoped out for now, to reinstate later)

These were designed and then deliberately removed from phase 1. They are not in the
schema or code; reinstating them means the changes noted.

- **Trait-based team sorting.** Exclusive-category traits (no two last-man defenders on
  one team, except special games). Needs an `isExclusive` flag on traits and an
  `isSpecial` flag on matches.
- **Auto-balance and captains' draft.** Auto-balance spreads exclusive-trait players
  first, then evens out summed rating, with a balance score; the draft is snake-order
  with captains. Trait weighting for the balance was never defined.
- **Automatic violation and card events.** D violations and yellow/red cards as live
  events with automatic penalties. Needs the `D_VIOLATION`, `YELLOW_CARD`, `RED_CARD`
  event types, point values, and a rule for avoiding double penalties with fines.

## Open items (confirm before building the dependent feature)

- [x] Point values: saves and tackles +1, low-concede band +2 (conceded 2 or fewer), man of the match +5 (decided)
- [ ] Rating constants and price mapping are first defaults (step 8); tune after real games
- [ ] Betting defaults (100 start, +10 weekly, pooled payouts, bets close at kick-off) are my choices; confirm or change after real use
- [ ] Post-lock corrections re-rate that gameweek and settle bets again, but later gameweeks' stored rating history is not rewritten (only the player's current rating moves by the difference); fantasy points follow automatically
- [ ] Late RSVP changes by an organizer after the lock do not trigger a re-rate (attendance, fines, events and man of the match do)
- [x] Organizer RSVP/attendance changes are audited (`attendance_audit_logs`, listed on the gameweek page)
- [x] Organizers add a missed goal, assist, save or tackle while reconciling (`addMissedEvent`)
- [x] Signing out clears the cached scoring page and roster snapshots; an unsynced queue is kept so no event is lost
- [ ] Auto-sub bench priority rule when several bench players attended (default: bench order)
- [ ] Before exposing the site to the public internet: serve over HTTPS (Caddy/Cloudflare Tunnel), add per-IP rate limiting at the proxy, and tighten the CSP with nonces
- [ ] Phone verification by SMS/WhatsApp OTP is not planned: the invite link already proves the organizer knows the person

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the app (needs `.env`; copy `.env.example`) |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run db:generate` | After editing `src/db/schema/`, write a new SQL migration into `drizzle/` (no database needed) |
| `npm run db:migrate` | Apply pending migrations to the database in `DATABASE_URL` |
| `npm run db:studio` | Browse the database in Drizzle Studio |
| `npm run test:db` | Integration tests against the real Postgres in `DATABASE_URL` (`*.int.test.ts`; each test rolls back its changes) |
| `npm run admin:create -- "Name" email phone` | Create the first super admin (asks for the password; registration is invite-only so nobody can invite the first user) |
| `npm run admin:promote -- <email> [ROLE]` | Change a user's role (default `SUPER_ADMIN`) |

The first migration (`drizzle/0000_init.sql`, 21 tables) is generated and committed.
To set up a fresh machine:

```bash
cp .env.example .env          # default URL matches docker-compose.yml
docker compose up -d          # Postgres 16 on localhost:5432
npm install
npm run db:migrate
```

Without Docker, any local Postgres works: create a database and point `DATABASE_URL`
in `.env` at it. Never edit an applied migration; change the schema and run
`npm run db:generate` to add a new one.

## Build order

1. Repo, tooling, Drizzle schema + first migration, shared constants (done)
2. Auth, roles (incl. super admin) + player profiles; trait editing (super admin only)
   (done; profile pictures are stored in the database)
3. Seasons, gameweeks, RSVP/attendance
   (done: organizers create seasons and gameweeks at `/admin/calendar` (kick-off entered in Nairobi time); players RSVP at `/gameweeks/[id]` until the 3-hour lock; organizers can set anyone's RSVP at any time and mark who attended)
4. Manual team sorting with the 3-hour lock
   (done: `/gameweeks/[id]/teams`; organizers add matches and move Going players between Team A/B until the lock, everyone can view; copy-teams-between-matches and renaming teams are not built)
5. Live scoring PWA (offline queue, undo) + reconciliation + audit log + locking
   (done: `/matches/[id]` (score, event log, claim scoring, reconcile, lock gameweek, audit log for organizers) and `/matches/[id]/score` (offline-first scoring screen; queue and last server snapshot kept in localStorage, `public/sw.js` caches the page and static assets, installable via `public/manifest.webmanifest`). Rules live in `src/server/scoring.ts` and the pure `src/lib/match-events.ts`. Not built yet: adding a missed assist/event during reconciliation, save/tackle scoring points)
6. Scoring engine (goal, assist, goal-diff bonus first; TBD values wired as set)
   (done: `src/server/points.ts` computes player points from events, attendance and fines on every request (nothing stored), via `breakdownMatch` in `src/lib/scoring/engine.ts`. Pages: `/gameweeks/[id]/points` (provisional until the gameweek is locked), `/leaderboard` (season player points), season stats on profiles. Save and key-tackle points stay 0 until decided)
7. Fines: violation catalog seed, issue/void flow, applied to gameweek scores
   (done: `src/server/fines.ts`; organizers load the standard violations and edit the catalog at `/admin/violations`, issue and void fines at `/gameweeks/[id]/fines`; fines show on profiles and feed the points page. Fines can still be issued after a gameweek is locked (organizers only, who and when are recorded); they are not in the event audit log)
8. Ratings update, fantasy squads, auto-sub, captain, transfers, leaderboards (done)
9. Partnerships, streaks, awards, WhatsApp notifications and result cards
   (done, minus automatic WhatsApp sending: `src/server/stats.ts` computes partnerships (assist→goal pairs) and season awards on demand (golden boot, top assister, best partnership, longest streak, player of the month = latest month), shown at `/awards` and on profiles. Streak counting is `players.currentStreak` (updated at lock) and `longestStreak` over played gameweeks. Sharing needs no integration: a match page has a wa.me link with a text summary (`src/lib/share.ts`) and a PNG result card at `/api/matches/[id]/card` (next/og; no emoji, they make it fetch a font from the internet). Automatic RSVP polls and "teams are set" messages wait on the WhatsApp decision)
10. Betting (done)
11. Follow-ups (done): man of the match (+5), late drop-out (-7), post-lock corrections (`src/server/corrections.ts` re-rates the gameweek and settles bets again after an override, fine, attendance or man of the match change on a locked gameweek), profile pictures, organizer password resets, "teams are set" message
12. Social (done): banter on matches, player of the week vote, gameweek recap card, revealed squads, season point adjustments (`/admin/adjustments`), name and picture in the masthead
13. Formats and chips (done): 4- to 6-a-side per gameweek (teams page), 8-player squads with lineups that follow the format, free fill-up for older squads, Triple Captain, Bench Boost and Free Hit
14. Colour, game day and engagement (done): colour roles (kits, medals, chips, gains and losses, live states) in `tokens.css`;
    defensive points; game-day checklist, one-pass attendance, RSVP nudge, same-time-next-week (`src/server/gameday.ts`);
    rename/copy teams with rating totals; notifications (`src/server/notifications.ts`, `/notifications`); fine appeals
    (`src/server/appeals.ts`); tap-to-swap lineups (`src/app/fantasy/lineup-editor.tsx`) and shirt names (`src/lib/names.ts`);
    personal gameweek summary, rank movement, head-to-head (`/fantasy/compare`), price movers and form (`src/server/form.ts`);
    live refresh on match and fantasy pages; pending presses, toasts, micro-animations, offline banner, install button.
    Drag-and-drop sorting, mini-leagues, Swahili copy and the server-side launch items (HTTPS, rate limits, backups) were left out.
15. Home feed (done): the phased game-day card and the touchline feed on `/`, with `/talk/[type]/[id]` threads
16. Engagement and simpler UX (done): instant taps (`src/app/instant.tsx`: forms send `_stay` and refresh in place),
    comment threads and player cards as sheets (`src/app/@sheet`), whole feed cards tappable, organizer tools moved
    to Run game day (`/gameweeks/[id]/run`) and match review (`/matches/[id]/review`), fantasy Team / Transfers /
    Points tabs, phone push with reminders, score predictions, goal of the week, props, achievements, duels,
    mini-leagues and game-day photos (each described under Social features and Notifications).
17. FPL feel (done): compulsory RSVP with Coming late and −10, squad names and kits, Points tab with
    gameweek stepper, player-gameweek sheet, matchday vs fantasy badges and strip, expandable tables
    with live refresh, fines on the scoring screen and score sheet, group photo behind results (migration 0024).
