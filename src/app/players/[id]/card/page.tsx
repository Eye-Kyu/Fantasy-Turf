import { redirect } from "next/navigation";

/** A player's card loaded directly (not from a tap) is just their profile. */
export default async function PlayerCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/players/${id}`);
}
