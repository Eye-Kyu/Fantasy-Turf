import { index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz } from "./columns";
import { users } from "./people";

// In-app notifications: a short line and where it leads. Written by the services when
// something happens to a person (teams set, a fine, a bet settled, a reply); read in
// the masthead bell. Never deleted, only marked read.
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
  },
  (t) => [index().on(t.userId, t.createdAt)],
);
