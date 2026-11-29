import { sql } from "drizzle-orm";
import { index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz } from "./columns";
import { users } from "./people";

// In-app notifications: a short line and where it leads. Written by the services when
// something happens to a person (teams set, a fine, a bet settled, a reply); read in
// the masthead bell. Never deleted, only marked read. Each is also pushed to the
// person's phones once (pushedAt), unless they muted that kind.
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // A stable kind ("teams-set", "fined", "bet-settled", "comment-reply", "appeal") for icons and tests.
    kind: text().notNull(),
    text: text().notNull(),
    href: text().notNull(),
    createdAt: createdAt(),
    readAt: timestamptz(),
    // When it was handed to the push services (or skipped); null while waiting.
    pushedAt: timestamptz(),
    // Set for reminders sent on a schedule, so each goes out once ("rsvp:<gameweek>").
    dedupeKey: text().unique(),
  },
  (t) => [index().on(t.userId, t.createdAt), index("notifications_unpushed_idx").on(t.createdAt).where(sql`${t.pushedAt} is null`)],
);

/** A browser or phone that asked for push notifications (one row per subscription endpoint). */
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: id(),
  userId: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  endpoint: text().notNull().unique(),
  p256dh: text().notNull(),
  auth: text().notNull(),
  createdAt: createdAt(),
});

/** A kind of notification a person does not want pushed (it still shows under the bell). */
export const pushMutes = pgTable(
  "push_mutes",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind] })],
);
