import { notFound } from "next/navigation";
import { can } from "@/lib/auth/permissions";
import { INVITE_TTL_DAYS } from "@/lib/auth/policy";
import { requireUser } from "@/server/current-user";
import { Notices } from "../../components";
import { siteUrl } from "../../site-url";
import { createInviteAction } from "./actions";

export default async function InvitesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; token?: string }>;
}) {
  const user = await requireUser();
  if (!can(user.role, "inviteUsers")) notFound();
  const { error, token } = await searchParams;

  const link = token ? await siteUrl(`/register?invite=${encodeURIComponent(token)}`) : null;

  return (
    <main>
      <h1>Invites</h1>
      <p className="muted">
        Each link works once and expires after {INVITE_TTL_DAYS} days. Send it to the player on WhatsApp.
      </p>
      <Notices error={error} />

      {link && (
        <div className="card stack">
          <p>Share this link now. It is shown only once.</p>
          <input type="text" readOnly value={link} aria-label="Invite link" />
        </div>
      )}

      <form action={createInviteAction}>
        <button type="submit">Create invite link</button>
      </form>
    </main>
  );
}
