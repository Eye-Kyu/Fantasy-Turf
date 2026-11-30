import { PlayerGameweek } from "../../../player-gameweek";

/** One player's gameweek as a page, when the link is opened directly (not from a tap). */
export default async function PlayerGameweekPage({ params, searchParams }: {
  params: Promise<{ id: string; gwId: string }>;
  searchParams: Promise<{ squad?: string }>;
}) {
  const { id, gwId } = await params;
  const { squad } = await searchParams;
  return (
    <main className="narrow">
      <PlayerGameweek playerId={id} gameweekId={gwId} squadId={squad} />
    </main>
  );
}
