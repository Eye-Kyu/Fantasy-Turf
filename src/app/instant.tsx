"use client";

import { Check, CircleCheck, Clock, X } from "lucide-react";
import { RSVP_CHOICES, RSVP_LABEL, type RsvpStatus } from "@/lib/domain";
import { createContext, type ReactNode, useContext, useOptimistic } from "react";
import { STAY_FIELD } from "@/lib/forms";
import { Avatar } from "./components";

/**
 * Instant controls: the tap shows its result at once (optimistic), the action saves it
 * and refreshes the page in place (no redirect, no jump), and the server's answer
 * replaces the guess when it arrives. If the action fails it redirects with the error,
 * so the message still shows. Each form is marked `data-instant`, so PendingForms leaves
 * it alone: a second tap is a real second change, not a double submit.
 */

type Action = (formData: FormData) => Promise<void>;

/** The hidden field that tells the action to stay on the page. */
export function StayField() {
  return <input type="hidden" name={STAY_FIELD} value="1" />;
}

function Hidden({ fields }: { fields: Record<string, string | undefined> }) {
  return (
    <>
      {Object.entries(fields).map(([name, value]) => (value === undefined ? null : <input key={name} type="hidden" name={name} value={value} />))}
      <StayField />
    </>
  );
}

const RSVP_ICON = { GOING: Check, GOING_LATE: Clock, NOT_GOING: X } as const;

/** Going / Coming late / Not going for one player. `playerId` only when an organizer answers for someone. */
export function RsvpButtons({ gameweekId, status, action, playerId, small = false, labels = true }: {
  gameweekId: string;
  status: RsvpStatus;
  action: Action;
  playerId?: string;
  small?: boolean;
  /** Icons beside the words. */
  labels?: boolean;
}) {
  const [shown, set] = useOptimistic(status);
  return (
    <span className="row-actions rsvp-buttons">
      {RSVP_CHOICES.map((choice) => {
        const Icon = RSVP_ICON[choice];
        return (
        <form
          key={choice}
          data-instant=""
          action={async (formData) => {
            set(choice);
            await action(formData);
          }}
        >
          <Hidden fields={{ gameweekId, playerId, status: choice }} />
          <button type="submit" className={`${small ? "small" : ""}${shown === choice ? "" : " ghost"}`} aria-pressed={shown === choice}>
            {labels && <Icon aria-hidden="true" />}
            {RSVP_LABEL[choice]}
          </button>
        </form>
        );
      })}
    </span>
  );
}

/** An organizer's "Mark here" toggle for one player. */
export function AttendedToggle({ gameweekId, playerId, attended, action }: { gameweekId: string; playerId: string; attended: boolean; action: Action }) {
  const [shown, set] = useOptimistic(attended);
  return (
    <form
      data-instant=""
      action={async (formData) => {
        set(!shown);
        await action(formData);
      }}
    >
      <Hidden fields={{ gameweekId, playerId, attended: String(!shown) }} />
      <button type="submit" className={`small ${shown ? "" : "ghost"}`} aria-pressed={shown}>
        {shown ? <><CircleCheck aria-hidden="true" />Here</> : "Mark here"}
      </button>
    </form>
  );
}

/**
 * A vote as a grid of faces: tap someone to vote for them, tap someone else to change it.
 * `fields` are the form fields besides the pick (`name`), e.g. the gameweek.
 */
export function FacePicker({ people, mine, action, fields, name = "playerId", label }: {
  people: readonly { id: string; playerId: string; name: string; detail?: string }[];
  mine: string | null;
  action: Action;
  fields: Record<string, string>;
  name?: string;
  label: string;
}) {
  const [shown, set] = useOptimistic(mine);
  return (
    <div className="face-picker" role="group" aria-label={label}>
      {people.map((person) => (
        <form
          key={person.id}
          data-instant=""
          action={async (formData) => {
            set(person.id);
            await action(formData);
          }}
        >
          <Hidden fields={{ ...fields, [name]: person.id }} />
          <button type="submit" className={`face-pick${shown === person.id ? " mine" : ""}`} aria-pressed={shown === person.id}>
            <Avatar playerId={person.playerId} name={person.name} size="m" />
            <span className="face-pick-name">{person.name}</span>
            {person.detail && <span className="face-pick-detail">{person.detail}</span>}
          </button>
        </form>
      ))}
    </div>
  );
}

const RemovedContext = createContext<(() => void) | null>(null);

/** A comment in a thread; it disappears as soon as its Remove button is tapped. */
export function CommentRow({ children }: { children: ReactNode }) {
  const [removed, remove] = useOptimistic(false, () => true);
  return (
    <RemovedContext.Provider value={() => remove(null)}>
      <li hidden={removed}>{children}</li>
    </RemovedContext.Provider>
  );
}

/** The Remove button inside a CommentRow. */
export function RemoveCommentButton({ commentId, back, action }: { commentId: string; back: string; action: Action }) {
  const hide = useContext(RemovedContext);
  return (
    <form
      data-instant=""
      action={async (formData) => {
        hide?.();
        await action(formData);
      }}
    >
      <Hidden fields={{ commentId, back }} />
      <button type="submit" className="link small-link">Remove</button>
    </form>
  );
}
