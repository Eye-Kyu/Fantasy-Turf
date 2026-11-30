/**
 * Where a tap on a player's name or face leads: their card, which opens as a sheet over
 * whatever page you are on (src/app/@sheet); loaded directly it is their profile.
 */
export const playerCardHref = (playerId: string) => `/players/${playerId}/card`;

/** One player's gameweek, matchday points and what they gave a fantasy squad; a sheet like the card. */
/** One player's gameweek sheet; with `squadId`, its fantasy line is that (revealed) squad's instead of the viewer's. */
export const playerGameweekHref = (playerId: string, gameweekId: string, squadId?: string) =>
  `/players/${playerId}/gameweeks/${gameweekId}${squadId ? `?squad=${squadId}` : ""}`;
