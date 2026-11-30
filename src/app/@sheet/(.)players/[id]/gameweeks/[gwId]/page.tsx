import { PlayerGameweek } from "../../../../../players/player-gameweek";
import { Sheet } from "../../../../../sheet";

/** One player's gameweek over the page, opened by tapping a shirt on the fantasy pitch. */
export default async function PlayerGameweekSheet({ params, searchParams }: {
  params: Promise<{ id: string; gwId: string }>;
  searchParams: Promise<{ squad?: string }>;
}) {
  const { id, gwId } = await params;
  const { squad } = await searchParams;
  return (
    <Sheet title="Gameweek points">
      <PlayerGameweek playerId={id} gameweekId={gwId} squadId={squad} />
    </Sheet>
  );
}
