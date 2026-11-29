"use client";

import { Send } from "lucide-react";
import { useEffect, useId, useOptimistic, useRef, useState } from "react";
import { SOCIAL } from "@/lib/constants";
import type { SocialTargetType } from "@/lib/domain";
import { StayField } from "../instant";

/** The custom event a Reply button sends to its thread's comment box. */
const REPLY_EVENT = "talk-reply";
const MAX_SUGGESTIONS = 5;

/** The "@na" being typed just before the caret, or null when the caret is not in a mention. */
function mentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const match = /(^|[^\p{L}\p{N}])@([\p{L}\p{N}][\p{L}\p{N} ]{0,20})?$/u.exec(text.slice(0, caret));
  if (!match) return null;
  return { start: caret - (match[2]?.length ?? 0) - 1, query: (match[2] ?? "").toLowerCase() };
}

/**
 * The box under a thread: type a comment, "@" brings up names to mention, and a Reply
 * button on any comment starts the box with "@Name ". Clears itself once sent.
 */
export function CommentBox({ targetType, targetId, back, people, action, placeholder = "Say something…" }: {
  targetType: SocialTargetType;
  targetId: string;
  back: string;
  /** Who can be mentioned, by display name. */
  people: readonly { playerId: string; name: string }[];
  action: (formData: FormData) => Promise<void>;
  placeholder?: string;
}) {
  const [value, setValue] = useState("");
  // What was just sent, shown under the thread until the page comes back with it.
  const [sending, addSending] = useOptimistic<string[], string>([], (list, body) => [...list, body]);
  const [caret, setCaret] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const threadKey = `${targetType}:${targetId}`;

  useEffect(() => {
    const onReply = (event: Event) => {
      const { key, name } = (event as CustomEvent<{ key: string; name: string }>).detail;
      if (key !== threadKey) return;
      setValue((current) => `@${name} ${current}`);
      box.current?.focus();
      box.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    window.addEventListener(REPLY_EVENT, onReply);
    return () => window.removeEventListener(REPLY_EVENT, onReply);
  }, [threadKey]);

  const mention = mentionQuery(value, caret);
  const suggestions = mention
    ? people
        .filter((p) => p.name.toLowerCase().split(/\s+/).some((word) => word.startsWith(mention.query)) || p.name.toLowerCase().startsWith(mention.query))
        .slice(0, MAX_SUGGESTIONS)
    : [];

  function pick(name: string) {
    if (!mention) return;
    const next = `${value.slice(0, mention.start)}@${name} ${value.slice(caret)}`;
    const at = mention.start + name.length + 2;
    setValue(next);
    setCaret(at);
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(at, at);
    });
  }

  return (
    <>
      {sending.map((body, i) => <p key={i} className="comment-sending" aria-live="polite"><span className="visually-hidden">Sending: </span>{body}</p>)}
      <form
        className="comment-box"
        data-instant=""
        action={async (formData) => {
          addSending(String(formData.get("body") ?? "").trim());
          setValue("");
          await action(formData);
        }}
      >
        <StayField />
        <input type="hidden" name="targetType" value={targetType} />
        <input type="hidden" name="targetId" value={targetId} />
        <input type="hidden" name="back" value={back} />
        <label className="visually-hidden" htmlFor={`${listId}-box`}>Add a comment</label>
        <textarea
          id={`${listId}-box`}
          ref={box}
          name="body"
          required
          rows={1}
          maxLength={SOCIAL.COMMENT_MAX_LENGTH}
          placeholder={placeholder}
          value={value}
          aria-controls={suggestions.length > 0 ? listId : undefined}
          onChange={(event) => {
            setValue(event.target.value);
            setCaret(event.target.selectionStart);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        />
        <button type="submit" className="small" aria-label="Post comment"><Send aria-hidden="true" /></button>
        {suggestions.length > 0 && (
          <div className="mention-list" id={listId} role="group" aria-label="Mention someone">
            {suggestions.map((p) => (
              <button key={p.playerId} type="button" className="small ghost" onClick={() => pick(p.name)}>@{p.name}</button>
            ))}
          </div>
        )}
      </form>
    </>
  );
}

/** Starts a reply to a comment: the thread's box gets "@Name " and the focus. */
export function ReplyButton({ targetType, targetId, name }: { targetType: SocialTargetType; targetId: string; name: string }) {
  return (
    <button
      type="button"
      className="link small-link"
      onClick={() => window.dispatchEvent(new CustomEvent(REPLY_EVENT, { detail: { key: `${targetType}:${targetId}`, name } }))}
    >
      Reply
    </button>
  );
}
