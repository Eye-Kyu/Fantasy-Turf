import { requireUser } from "@/server/current-user";
import { PlayerCard } from "../../../../players/player-card";
import { Sheet } from "../../../../sheet";

/** A player's card over the page, opened by tapping their name or face. */
export default async function PlayerCardSheet({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  return (
    <Sheet title="Player">
      <PlayerCard playerId={id} />
    </Sheet>
  );
}
